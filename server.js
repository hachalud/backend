const express = require("express");
const cors = require("cors");
const mysql = require("mysql2/promise");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");

const app = express();
const PORT = 5000;
const JWT_SECRET = "your_secret_key";

app.use(cors({ origin: "http://localhost:5173", credentials: true }));
app.use(express.json());

let db;

const initDB = async () => {
  const connection = await mysql.createConnection({
    host: "127.0.0.1",
    user: "root",
    password: "root",
    port: 3306,
  });
  await connection.query("CREATE DATABASE IF NOT EXISTS bookrental");
  await connection.end();

  db = mysql.createPool({
    host: "127.0.0.1",
    user: "root",
    password: "root",
    database: "bookrental",
    port: 3306,
  });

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

  // Rentals with standardized statuses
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
};

initDB();

// POST rental request (user)
app.post("/api/rentals", async (req, res) => {
  const { user_id, book_id } = req.body;
  try {
    await db.query(
      "INSERT INTO rentals (user_id, book_id, status) VALUES (?,?,?)",
      [user_id, book_id, "REQUESTED"]
    );
    res.json({ message: "Rental request submitted" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

// GET pending rentals (admin)
app.get("/api/rentals", async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT r.id, r.status, u.name AS user, b.title AS book
      FROM rentals r
      JOIN users u ON r.user_id = u.id
      JOIN books b ON r.book_id = b.id
      WHERE r.status = 'REQUESTED'
    `);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

app.put("/api/rentals/:id", async (req, res) => {
  const { status } = req.body; // APPROVED | REJECTED
  const rentalId = req.params.id;

  try {
    // Fetch book_id and current quantity
    const [rentalRows] = await db.query(
      `SELECT book_id FROM rentals WHERE id = ?`, 
      [rentalId]
    );

    if (rentalRows.length === 0) {
      return res.status(404).json({ message: "Rental not found" });
    }

    const bookId = rentalRows[0].book_id;

    // If approving, check quantity
    if (status === "APPROVED") {
      const [bookRows] = await db.query(
        `SELECT quantity FROM books WHERE id = ?`, 
        [bookId]
      );

      if (bookRows.length === 0) {
        return res.status(404).json({ message: "Book not found" });
      }

      if (bookRows[0].quantity <= 0) {
        return res.status(400).json({ message: "Cannot approve — book out of stock" });
      }

      // Reduce quantity
      await db.query(`
        UPDATE books 
        SET quantity = quantity - 1
        WHERE id = ?
      `, [bookId]);
    }

    // Update rental status
    await db.query(
      "UPDATE rentals SET status = ? WHERE id = ?",
      [status, rentalId]
    );

    res.json({ message: `Rental ${status}` });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Error updating rental" });
  }
});


app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
