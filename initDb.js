const mysql = require("mysql2/promise");
const db = require("./db");

const initDB = async () => {
  try {
    // 1. Create DB if it doesn't exist (using raw connection)
    const connection = await mysql.createConnection({
      host: "127.0.0.1",
      user: "root",
      password: "root",
      port: 3306,
    });
    await connection.query("CREATE DATABASE IF NOT EXISTS bookrental");
    await connection.end();

    // 2. Create Tables (using the pool)
    // Users & roles
    await db.query(`
      CREATE TABLE IF NOT EXISTS roles (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(50) UNIQUE NOT NULL
      )
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100),
        email VARCHAR(100) UNIQUE,
        password VARCHAR(255),
        role_id INT,
        FOREIGN KEY (role_id) REFERENCES roles(id)
      )
    `);

    // Books
    await db.query(`
      CREATE TABLE IF NOT EXISTS books (
        id INT AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(200),
        author VARCHAR(100),
        quantity INT DEFAULT 1
      )
    `);

    // Rentals
    await db.query(`
      CREATE TABLE IF NOT EXISTS rentals (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT,
        book_id INT,
        status ENUM('REQUESTED','APPROVED','REJECTED','RETURNED') DEFAULT 'REQUESTED',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id),
        FOREIGN KEY (book_id) REFERENCES books(id)
      )
    `);

    // Seed roles
    await db.query(`INSERT IGNORE INTO roles (id,name) VALUES (1,'customer'),(2,'employee'),(3,'admin')`);
    
    console.log("Database initialized successfully");
  } catch (err) {
    console.error("Error initializing database:", err);
  }
};

module.exports = initDB;