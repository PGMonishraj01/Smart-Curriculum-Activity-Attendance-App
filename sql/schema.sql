CREATE DATABASE IF NOT EXISTS smart_curriculum;
USE smart_curriculum;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(120) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin','staff','student') NOT NULL,
  subject VARCHAR(120) NULL,
  year INT NULL,
  department VARCHAR(100) NULL,
  section VARCHAR(10) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_users_role_class (role, year, department, section)
);

CREATE TABLE IF NOT EXISTS attendance (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_id INT NOT NULL,
  staff_id INT NOT NULL,
  subject VARCHAR(120) NOT NULL,
  attendance_date DATE NOT NULL,
  status ENUM('present','absent') NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_attendance (student_id, attendance_date, subject),
  KEY idx_attendance_staff_date_subject (staff_id, attendance_date, subject),
  CONSTRAINT fk_att_student FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_att_staff FOREIGN KEY (staff_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS staff_assignments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  staff_id INT NOT NULL,
  year INT NOT NULL,
  department VARCHAR(100) NOT NULL,
  section VARCHAR(10) NOT NULL,
  subject VARCHAR(120) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_staff_assignment (staff_id, year, department, section, subject),
  KEY idx_staff_assignment_class (staff_id, year, department, section),
  CONSTRAINT fk_staff_assignment_user FOREIGN KEY (staff_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS activities (
  id INT AUTO_INCREMENT PRIMARY KEY,
  subject VARCHAR(120) NOT NULL,
  title VARCHAR(150) NOT NULL,
  description TEXT NOT NULL,
  type ENUM('homework','assignment') NOT NULL,
  due_date DATE NOT NULL,
  year INT NOT NULL,
  department VARCHAR(100) NOT NULL,
  section VARCHAR(10) NOT NULL,
  created_by INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_activities_class_due_subject (year, department, section, subject, due_date),
  CONSTRAINT fk_activity_staff FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS submissions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  activity_id INT NOT NULL,
  student_id INT NOT NULL,
  work_link VARCHAR(500) NOT NULL,
  status ENUM('submitted','reviewed') DEFAULT 'submitted',
  submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_submission (activity_id, student_id),
  KEY idx_submissions_student_status (student_id, status),
  CONSTRAINT fk_sub_activity FOREIGN KEY (activity_id) REFERENCES activities(id) ON DELETE CASCADE,
  CONSTRAINT fk_sub_student FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Optional bootstrap: the server can auto-create the first admin user
-- when ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD are set in .env.
