const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const pool = require("./db");
const { ensureRole } = require("./middleware");
require("dotenv").config();

const app = express();
const PORT = process.env.PORT || 3000;
const ALLOWED_YEARS = [1, 2, 3, 4];
const ALLOWED_SECTIONS = ["A", "B", "C", "D"];
const ALLOWED_DEPARTMENTS = ["CSE", "IT", "ECE", "EEE", "MECH", "CIVIL"];

function isValidDate(value) {
  return Boolean(value) && !Number.isNaN(new Date(value).getTime());
}

function normalizeSubject(value) {
  return value?.trim().replace(/\s+/g, " ");
}

function ensureArray(value) {
  if (Array.isArray(value)) return value;
  if (value === undefined || value === null) return [];
  return [value];
}

function parseStaffAssignments(body) {
  const years = ensureArray(body.assignmentYear);
  const departments = ensureArray(body.assignmentDepartment);
  const sections = ensureArray(body.assignmentSection);
  const subjects = ensureArray(body.assignmentSubject);
  const assignments = [];

  for (let index = 0; index < Math.max(years.length, departments.length, sections.length, subjects.length); index += 1) {
    const year = Number(years[index]);
    const department = departments[index]?.trim().toUpperCase();
    const section = sections[index]?.trim().toUpperCase();
    const subject = normalizeSubject(subjects[index]);

    if (!year && !department && !section && !subject) continue;

    assignments.push({ year, department, section, subject });
  }

  return assignments;
}

function validateStaffAssignments(assignments) {
  if (!assignments.length) return "At least one staff assignment is required";

  for (const assignment of assignments) {
    if (!ALLOWED_YEARS.includes(assignment.year)) return "Each staff assignment must have a valid year";
    if (!ALLOWED_DEPARTMENTS.includes(assignment.department)) return "Each staff assignment must have a valid department";
    if (!ALLOWED_SECTIONS.includes(assignment.section)) return "Each staff assignment must have a valid section";
    if (!assignment.subject) return "Each staff assignment must include a subject";
  }

  return null;
}

async function fetchStaffAssignments(staffId) {
  const [rows] = await pool.query(
    "SELECT id, staff_id, year, department, section, subject FROM staff_assignments WHERE staff_id=? ORDER BY year ASC, department ASC, section ASC, subject ASC",
    [staffId]
  );
  return rows;
}

async function replaceStaffAssignments(staffId, assignments) {
  await pool.query("DELETE FROM staff_assignments WHERE staff_id=?", [staffId]);

  for (const assignment of assignments) {
    await pool.query(
      "INSERT INTO staff_assignments (staff_id, year, department, section, subject) VALUES (?, ?, ?, ?, ?)",
      [staffId, assignment.year, assignment.department, assignment.section, assignment.subject]
    );
  }
}

async function fetchUsersByRole(role, searchTerm = "") {
  let query = "SELECT id, name, email, subject, year, department, section FROM users WHERE role=? ";
  const params = [role];

  if (searchTerm) {
    const like = `%${searchTerm}%`;
    query += "AND (name LIKE ? OR email LIKE ? OR department LIKE ? OR section LIKE ?) ";
    params.push(like, like, like, like);
  }

  query += "ORDER BY name ASC";
  const [rows] = await pool.query(query, params);
  return rows;
}

async function countUsersByRole(role) {
  const [rows] = await pool.query("SELECT COUNT(*) AS total FROM users WHERE role=?", [role]);
  return rows[0].total || 0;
}

app.set("view engine", "ejs");
app.use(express.urlencoded({ extended: true }));
app.use(express.static("public"));
app.use(
  session({
    secret: process.env.SESSION_SECRET || "dev_secret",
    resave: false,
    saveUninitialized: false
  })
);

app.use((req, res, next) => {
  res.locals.user = req.session.user || null;
  next();
});

app.get("/", (req, res) => {
  if (!req.session.user) return res.redirect("/login");
  if (req.session.user.role === "admin") return res.redirect("/admin/dashboard");
  if (req.session.user.role === "staff") return res.redirect("/staff/dashboard");
  return res.redirect("/student/dashboard");
});

app.get("/login", (req, res) => {
  res.render("login", { error: null, success: null });
});

app.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    const [rows] = await pool.query("SELECT * FROM users WHERE email = ?", [email]);
    if (!rows.length) {
      return res.render("login", { error: "Invalid credentials", success: null });
    }
    const user = rows[0];
    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.render("login", { error: "Invalid credentials", success: null });
    }

    req.session.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      subject: user.subject,
      year: user.year,
      department: user.department,
      section: user.section
    };
    res.redirect("/");
  } catch (err) {
    res.status(500).send(err.message);
  }
});

app.get("/forgot-password", (req, res) => {
  res.render("forgot-password", { error: null, success: null });
});

app.post("/forgot-password", async (req, res) => {
  try {
    const { email, newPassword } = req.body;
    const [rows] = await pool.query("SELECT id FROM users WHERE email = ?", [email]);
    if (!rows.length) {
      return res.render("forgot-password", { error: "Email not found", success: null });
    }
    const hash = await bcrypt.hash(newPassword, 10);
    await pool.query("UPDATE users SET password_hash = ? WHERE email = ?", [hash, email]);
    res.render("login", { error: null, success: "Password reset successful. Please login." });
  } catch (err) {
    res.status(500).send(err.message);
  }
});

app.get("/logout", (req, res) => {
  req.session.destroy(() => res.redirect("/login"));
});

app.get("/staff/dashboard", ensureRole("staff"), async (req, res) => {
  const staff = req.session.user;
  const assignments = await fetchStaffAssignments(staff.id);
  const activeAssignment =
    assignments.find((assignment) => assignment.id === Number(req.query.assignmentId)) || assignments[0] || null;
  const [students] = activeAssignment
    ? await pool.query(
        "SELECT id, name, year, department, section FROM users WHERE role='student' AND year=? AND department=? AND section=? ORDER BY name ASC",
        [activeAssignment.year, activeAssignment.department, activeAssignment.section]
      )
    : [[]];
  const [items] = activeAssignment
    ? await pool.query(
        "SELECT * FROM activities WHERE created_by=? AND year=? AND department=? AND section=? AND subject=? ORDER BY due_date ASC",
        [staff.id, activeAssignment.year, activeAssignment.department, activeAssignment.section, activeAssignment.subject]
      )
    : [[]];
  const [submissionRows] = items.length
    ? await pool.query(
        `SELECT
          submissions.activity_id,
          submissions.student_id,
          submissions.work_link,
          submissions.status,
          submissions.submitted_at
        FROM submissions
        WHERE submissions.activity_id IN (${items.map(() => "?").join(",")})`,
        items.map((item) => item.id)
      )
    : [[]];
  const submissionMap = {};
  submissionRows.forEach((row) => {
    submissionMap[`${row.activity_id}:${row.student_id}`] = row;
  });
  const activitySubmissions = items.map((item) => ({
    ...item,
    studentStatuses: students.map((student) => {
      const submission = submissionMap[`${item.id}:${student.id}`];
      return {
        student,
        status: submission?.status || "pending",
        workLink: submission?.work_link || null,
        submittedAt: submission?.submitted_at || null
      };
    })
  }));

  res.render("staff-dashboard", {
    assignments,
    activeAssignment,
    students,
    items,
    activitySubmissions,
    error: req.query.error || null,
    success: req.query.success || null
  });
});

app.post("/staff/attendance", ensureRole("staff"), async (req, res) => {
  try {
    const staff = req.session.user;
    const attendanceDate = req.body.attendanceDate;
    const assignmentId = Number(req.body.assignmentId);
    const selected = req.body.presentStudents || [];
    const assignments = await fetchStaffAssignments(staff.id);
    const activeAssignment = assignments.find((assignment) => assignment.id === assignmentId);

    if (!isValidDate(attendanceDate)) {
      return res.redirect("/staff/dashboard?error=Select+a+valid+attendance+date");
    }
    if (!activeAssignment) {
      return res.redirect("/staff/dashboard?error=Select+a+valid+staff+assignment");
    }

    const [students] = await pool.query(
      "SELECT id FROM users WHERE role='student' AND year=? AND department=? AND section=?",
      [activeAssignment.year, activeAssignment.department, activeAssignment.section]
    );

    if (!students.length) {
      return res.redirect("/staff/dashboard?error=No+students+found+for+this+class");
    }

    for (const s of students) {
      const status = Array.isArray(selected)
        ? selected.includes(String(s.id)) ? "present" : "absent"
        : selected === String(s.id) ? "present" : "absent";
      await pool.query(
        "INSERT INTO attendance (student_id, staff_id, subject, attendance_date, status) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE status = VALUES(status), staff_id = VALUES(staff_id), subject = VALUES(subject)",
        [s.id, staff.id, activeAssignment.subject, attendanceDate, status]
      );
    }

    res.redirect(`/staff/dashboard?assignmentId=${activeAssignment.id}&success=Attendance+saved+successfully`);
  } catch (err) {
    res.redirect("/staff/dashboard?error=Unable+to+save+attendance");
  }
});

app.post("/staff/activity", ensureRole("staff"), async (req, res) => {
  try {
    const { title, description, type, dueDate } = req.body;
    const assignmentId = Number(req.body.assignmentId);
    const assignments = await fetchStaffAssignments(req.session.user.id);
    const activeAssignment = assignments.find((assignment) => assignment.id === assignmentId);

    if (!activeAssignment || !title?.trim() || !description?.trim() || !["homework", "assignment"].includes(type)) {
      return res.redirect("/staff/dashboard?error=Fill+all+activity+fields+correctly");
    }
    if (!isValidDate(dueDate)) {
      return res.redirect("/staff/dashboard?error=Select+a+valid+due+date");
    }

    await pool.query(
      "INSERT INTO activities (subject, title, description, type, due_date, year, department, section, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [
        activeAssignment.subject,
        title.trim(),
        description.trim(),
        type,
        dueDate,
        activeAssignment.year,
        activeAssignment.department,
        activeAssignment.section,
        req.session.user.id
      ]
    );
    res.redirect(`/staff/dashboard?assignmentId=${activeAssignment.id}&success=Activity+published+successfully`);
  } catch (err) {
    res.redirect("/staff/dashboard?error=Unable+to+publish+activity");
  }
});

app.get("/student/dashboard", ensureRole("student"), async (req, res) => {
  const student = req.session.user;
  const workView = ["pending", "submitted"].includes(req.query.workView) ? req.query.workView : "pending";
  const [attendanceBySubject] = await pool.query(
    "SELECT subject, SUM(status='present') AS present_count, COUNT(*) AS total_count FROM attendance WHERE student_id=? GROUP BY subject ORDER BY subject ASC",
    [student.id]
  );
  const present = attendanceBySubject.reduce((sum, row) => sum + (row.present_count || 0), 0);
  const total = attendanceBySubject.reduce((sum, row) => sum + (row.total_count || 0), 0);
  const percentage = total ? ((present / total) * 100).toFixed(2) : "0.00";
  const attendanceSummary = attendanceBySubject.map((row) => ({
    subject: row.subject,
    percentage: row.total_count ? ((row.present_count / row.total_count) * 100).toFixed(2) : "0.00",
    presentCount: row.present_count || 0,
    totalCount: row.total_count || 0
  }));

  const [activities] = await pool.query(
    "SELECT * FROM activities WHERE year=? AND department=? AND section=? ORDER BY due_date ASC, subject ASC",
    [student.year, student.department, student.section]
  );
  const [submissions] = await pool.query(
    "SELECT * FROM submissions WHERE student_id=?",
    [student.id]
  );

  const submissionMap = {};
  for (const sub of submissions) submissionMap[sub.activity_id] = sub;

  const pendingActivities = [];
  const submittedActivities = [];

  activities.forEach((activity) => {
    const submission = submissionMap[activity.id];
    const activityWithSubmission = {
      ...activity,
      submission: submission || null
    };

    if (submission && ["submitted", "reviewed"].includes(submission.status)) {
      submittedActivities.push(activityWithSubmission);
      return;
    }

    pendingActivities.push(activityWithSubmission);
  });

  res.render("student-dashboard", {
    percentage,
    attendanceSummary,
    activities,
    submissionMap,
    pendingActivities,
    submittedActivities,
    workView,
    error: req.query.error || null,
    success: req.query.success || null
  });
});

app.post("/student/submit", ensureRole("student"), async (req, res) => {
  try {
    const { activityId, workLink } = req.body;
    const student = req.session.user;

    if (!activityId || !workLink?.trim()) {
      return res.redirect("/student/dashboard?error=Activity+and+submission+link+are+required");
    }

    try {
      new URL(workLink);
    } catch (urlError) {
      return res.redirect("/student/dashboard?error=Enter+a+valid+URL+for+your+submission");
    }

    const [activities] = await pool.query(
      "SELECT id FROM activities WHERE id=? AND year=? AND department=? AND section=?",
      [activityId, student.year, student.department, student.section]
    );

    if (!activities.length) {
      return res.redirect("/student/dashboard?error=Selected+activity+was+not+found");
    }

    await pool.query(
      "INSERT INTO submissions (activity_id, student_id, work_link, status) VALUES (?, ?, ?, 'submitted') ON DUPLICATE KEY UPDATE work_link=VALUES(work_link), status='submitted', submitted_at=NOW()",
      [activityId, student.id, workLink.trim()]
    );
    res.redirect("/student/dashboard?success=Work+submitted+successfully");
  } catch (err) {
    res.redirect("/student/dashboard?error=Unable+to+submit+work");
  }
});

app.get("/student/profile", ensureRole("student"), async (req, res) => {
  const [rows] = await pool.query(
    "SELECT id, name, email, role, subject, year, department, section FROM users WHERE id=?",
    [req.session.user.id]
  );
  res.render("student-profile", { profile: rows[0] });
});

app.get("/admin/dashboard", ensureRole("admin"), async (req, res) => {
  const selectedRole = ["staff", "student", "create"].includes(req.query.role) ? req.query.role : "";
  const searchTerm = req.query.search?.trim() || "";
  const selectedYear = req.query.year ? Number(req.query.year) : null;
  const selectedDepartment = req.query.department?.trim().toUpperCase() || "";
  const selectedSection = req.query.section?.trim().toUpperCase() || "";
  const staffCount = await countUsersByRole("staff");
  const studentCount = await countUsersByRole("student");
  const staffs = selectedRole === "staff" ? await fetchUsersByRole("staff", searchTerm) : [];
  let students = [];
  const hasStudentFilters =
    selectedRole === "student" &&
    ALLOWED_YEARS.includes(selectedYear) &&
    ALLOWED_DEPARTMENTS.includes(selectedDepartment) &&
    ALLOWED_SECTIONS.includes(selectedSection);

  if (hasStudentFilters) {
    let query =
      "SELECT id, name, email, subject, year, department, section FROM users WHERE role='student' AND year=? AND department=? AND section=? ";
    const params = [selectedYear, selectedDepartment, selectedSection];

    if (searchTerm) {
      const like = `%${searchTerm}%`;
      query += "AND (name LIKE ? OR email LIKE ?) ";
      params.push(like, like);
    }

    query += "ORDER BY name ASC";
    const [rows] = await pool.query(query, params);
    students = rows;
  }

  res.render("admin-dashboard", {
    staffs,
    students,
    staffCount,
    studentCount,
    selectedRole,
    searchTerm,
    selectedYear,
    selectedDepartment,
    selectedSection,
    hasStudentFilters,
    allowedYears: ALLOWED_YEARS,
    allowedDepartments: ALLOWED_DEPARTMENTS,
    allowedSections: ALLOWED_SECTIONS,
    error: req.query.error || null,
    success: req.query.success || null
  });
});

app.post("/admin/users", ensureRole("admin"), async (req, res) => {
  try {
    const { name, email, password, role, year, department, section } = req.body;
    const normalizedSubject = normalizeSubject(req.body.subject);
    const normalizedYear = Number(year);
    const normalizedDepartment = department?.trim().toUpperCase();
    const normalizedSection = section?.trim().toUpperCase();
    const staffAssignments = parseStaffAssignments(req.body);

    if (!name || !email || !password || !role) {
      return res.redirect("/admin/dashboard?role=create&error=All+required+fields+must+be+filled");
    }
    if (!["staff", "student"].includes(role)) {
      return res.redirect("/admin/dashboard?role=create&error=Only+staff+or+student+accounts+can+be+created");
    }
    if (role === "staff") {
      const assignmentError = validateStaffAssignments(staffAssignments);
      if (assignmentError) {
        return res.redirect(`/admin/dashboard?role=create&error=${encodeURIComponent(assignmentError).replace(/%20/g, "+")}`);
      }
    }
    if (role === "student" && (!year || !department || !section)) {
      return res.redirect("/admin/dashboard?role=create&error=Year%2C+department+and+section+are+required");
    }
    if (role === "student" && !ALLOWED_YEARS.includes(normalizedYear)) {
      return res.redirect("/admin/dashboard?role=create&error=Year+must+be+between+1+and+4");
    }
    if (role === "student" && !ALLOWED_DEPARTMENTS.includes(normalizedDepartment)) {
      return res.redirect("/admin/dashboard?role=create&error=Select+a+valid+department");
    }
    if (role === "student" && !ALLOWED_SECTIONS.includes(normalizedSection)) {
      return res.redirect("/admin/dashboard?role=create&error=Select+a+valid+section");
    }

    const [existing] = await pool.query("SELECT id FROM users WHERE email = ?", [email.trim()]);
    if (existing.length) {
      return res.redirect("/admin/dashboard?role=create&error=Email+already+exists");
    }

    const hash = await bcrypt.hash(password, 10);
    const primaryAssignment = role === "staff" ? staffAssignments[0] : null;
    const [result] = await pool.query(
      "INSERT INTO users (name, email, password_hash, role, subject, year, department, section) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [
        name.trim(),
        email.trim(),
        hash,
        role,
        role === "staff" ? primaryAssignment.subject : null,
        role === "staff" ? primaryAssignment.year : normalizedYear,
        role === "staff" ? primaryAssignment.department : normalizedDepartment,
        role === "staff" ? primaryAssignment.section : normalizedSection
      ]
    );

    if (role === "staff") {
      await replaceStaffAssignments(result.insertId, staffAssignments);
    }

    res.redirect("/admin/dashboard?role=create&success=User+created+successfully");
  } catch (err) {
    res.redirect("/admin/dashboard?role=create&error=Unable+to+create+user");
  }
});

app.get("/admin/users/:id/edit", ensureRole("admin"), async (req, res) => {
  try {
    const [rows] = await pool.query(
      "SELECT id, name, email, role, subject, year, department, section FROM users WHERE id=? AND role IN ('staff','student')",
      [req.params.id]
    );

    if (!rows.length) {
      return res.redirect("/admin/dashboard?error=User+not+found");
    }

    res.render("edit-user", {
      userToEdit: rows[0],
      staffAssignments: rows[0].role === "staff" ? await fetchStaffAssignments(rows[0].id) : [],
      allowedYears: ALLOWED_YEARS,
      allowedSections: ALLOWED_SECTIONS,
      allowedDepartments: ALLOWED_DEPARTMENTS,
      error: req.query.error || null
    });
  } catch (err) {
    res.redirect("/admin/dashboard?error=Unable+to+load+user");
  }
});

app.post("/admin/users/:id/edit", ensureRole("admin"), async (req, res) => {
  try {
    const userId = req.params.id;
    const { name, email, password, role, year, department, section } = req.body;
    const normalizedSubject = normalizeSubject(req.body.subject);
    const normalizedYear = Number(year);
    const normalizedDepartment = department?.trim().toUpperCase();
    const normalizedSection = section?.trim().toUpperCase();
    const staffAssignments = parseStaffAssignments(req.body);

    if (!name || !email || !role || !year || !department || !section) {
      return res.redirect(`/admin/users/${userId}/edit?error=All+required+fields+must+be+filled`);
    }
    if (!["staff", "student"].includes(role)) {
      return res.redirect(`/admin/users/${userId}/edit?error=Only+staff+or+student+accounts+can+be+edited`);
    }
    if (role === "staff") {
      const assignmentError = validateStaffAssignments(staffAssignments);
      if (assignmentError) {
        return res.redirect(`/admin/users/${userId}/edit?error=${encodeURIComponent(assignmentError).replace(/%20/g, "+")}`);
      }
    }
    if (role === "student" && !ALLOWED_YEARS.includes(normalizedYear)) {
      return res.redirect(`/admin/users/${userId}/edit?error=Year+must+be+between+1+and+4`);
    }
    if (role === "student" && !ALLOWED_DEPARTMENTS.includes(normalizedDepartment)) {
      return res.redirect(`/admin/users/${userId}/edit?error=Select+a+valid+department`);
    }
    if (role === "student" && !ALLOWED_SECTIONS.includes(normalizedSection)) {
      return res.redirect(`/admin/users/${userId}/edit?error=Select+a+valid+section`);
    }

    const [existing] = await pool.query("SELECT id FROM users WHERE email = ? AND id <> ?", [email.trim(), userId]);
    if (existing.length) {
      return res.redirect(`/admin/users/${userId}/edit?error=Email+already+exists`);
    }

    const primaryAssignment = role === "staff" ? staffAssignments[0] : null;
    if (password?.trim()) {
      const hash = await bcrypt.hash(password.trim(), 10);
      await pool.query(
        "UPDATE users SET name=?, email=?, password_hash=?, role=?, subject=?, year=?, department=?, section=? WHERE id=? AND role IN ('staff','student')",
        [
          name.trim(),
          email.trim(),
          hash,
          role,
          role === "staff" ? primaryAssignment.subject : null,
          role === "staff" ? primaryAssignment.year : normalizedYear,
          role === "staff" ? primaryAssignment.department : normalizedDepartment,
          role === "staff" ? primaryAssignment.section : normalizedSection,
          userId
        ]
      );
    } else {
      await pool.query(
        "UPDATE users SET name=?, email=?, role=?, subject=?, year=?, department=?, section=? WHERE id=? AND role IN ('staff','student')",
        [
          name.trim(),
          email.trim(),
          role,
          role === "staff" ? primaryAssignment.subject : null,
          role === "staff" ? primaryAssignment.year : normalizedYear,
          role === "staff" ? primaryAssignment.department : normalizedDepartment,
          role === "staff" ? primaryAssignment.section : normalizedSection,
          userId
        ]
      );
    }

    if (role === "staff") {
      await replaceStaffAssignments(userId, staffAssignments);
    } else {
      await pool.query("DELETE FROM staff_assignments WHERE staff_id=?", [userId]);
    }

    res.redirect("/admin/dashboard?success=User+updated+successfully");
  } catch (err) {
    res.redirect("/admin/dashboard?error=Unable+to+update+user");
  }
});

app.post("/admin/users/:id/delete", ensureRole("admin"), async (req, res) => {
  try {
    const [result] = await pool.query(
      "DELETE FROM users WHERE id=? AND role IN ('staff','student')",
      [req.params.id]
    );

    if (!result.affectedRows) {
      return res.redirect("/admin/dashboard?error=User+not+found+or+cannot+be+deleted");
    }

    res.redirect("/admin/dashboard?success=User+deleted+successfully");
  } catch (err) {
    res.redirect("/admin/dashboard?error=Unable+to+delete+user");
  }
});

async function bootstrapAdminUser() {
  try {
    const [rows] = await pool.query("SELECT id FROM users WHERE role = 'admin' LIMIT 1");
    if (rows.length) return;

    const adminName = process.env.ADMIN_NAME?.trim();
    const adminEmail = process.env.ADMIN_EMAIL?.trim();
    const adminPassword = process.env.ADMIN_PASSWORD;

    if (!adminName || !adminEmail || !adminPassword) {
      console.warn("No admin user found. Set ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD to auto-create one.");
      return;
    }

    const hash = await bcrypt.hash(adminPassword, 10);
    await pool.query(
      "INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'admin')",
      [adminName, adminEmail, hash]
    );
    console.log(`Bootstrap admin created for ${adminEmail}`);
  } catch (err) {
    console.error("Admin bootstrap failed:", err.message);
  }
}

bootstrapAdminUser().finally(() => {
  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
});
