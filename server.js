const express = require("express");
const cors = require("cors");
const mysql = require("mysql2/promise");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");

const app = express();
const PORT = 5000;
const JWT_SECRET = "your_secret_key"; // Change this to a strong secret

const corsOptions = {
  origin: "http://localhost:5173",
  credentials: true,
};

app.use(cors(corsOptions));
app.use(express.json());

let db;

/* ============================
   DATABASE INITIALIZATION
============================ */
const initDB = async () => {
  try {
    const connection = await mysql.createConnection({
      host: "127.0.0.1",
      user: "root",
      password: "root",
      port: 3306,
    });

    await connection.query(`CREATE DATABASE IF NOT EXISTS bookrental`);
    await connection.end();

    db = mysql.createPool({
      host: "127.0.0.1",
      user: "root",
      password: "root",
      database: "bookrental",
      port: 3306,
    });

    // Roles table
    await db.query(`
      CREATE TABLE IF NOT EXISTS roles (
        id INT PRIMARY KEY,
        name VARCHAR(50) UNIQUE NOT NULL
      )
    `);

    // Users table
    await db.query(`
      CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100),
        email VARCHAR(100) UNIQUE,
        phone VARCHAR(20),
        password VARCHAR(255),
        role_id INT,
        FOREIGN KEY (role_id) REFERENCES roles(id)
      )
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS books (
      id INT AUTO_INCREMENT PRIMARY KEY,
      title VARCHAR(200),
      Isbn VARCHAR(50),
      author VARCHAR(100),
      available BOOLEAN DEFAULT true,
      quantity INT DEFAULT 1
      )
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS rentals (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT,
        book_id INT,
        status ENUM('pending','approved','rejected','returned') DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id),
        FOREIGN KEY (book_id) REFERENCES books(id)
      )
    `);

    // Seed roles
    await db.query(`
      INSERT IGNORE INTO roles (id,name)
      VALUES (1,'customer'),(2,'employee'),(3,'admin')
    `);

    // Seed first admin if not exists
    const [admins] = await db.query(`SELECT * FROM users WHERE role_id = 3`);
    if (admins.length === 0) {
      const hash = await bcrypt.hash("admin123", 10);
      await db.query(`
        INSERT INTO users (name,email,phone,password,role_id)
        VALUES ('Super Admin','admin@mail.com','0000000000',?,3)
      `, [hash]);
      console.log("✅ First admin created: admin@mail.com / admin123");
    }

    // // Run migrations or updates after connection is established
    // // ALTER TABLE books ADD COLUMN quantity INT DEFAULT 1;
    // try {
    //   await db.query(`ALTER TABLE books ADD COLUMN quantity INT DEFAULT 1`);
    // } catch (e) {
    //   // Ignore error if column exists or handle gracefully
    // }

    console.log("✅ Database & Tables Initialized");
  } catch (err) {
    console.error("DB Init Error:", err);
  }
};

initDB();

/* ============================
   AUTH ROUTES
============================ */

// Customer Registration
app.post("/api/auth/register", async (req, res) => {
  const { name, email, phone, password } = req.body;
  try {
    const hash = await bcrypt.hash(password, 10);
    await db.query(
      `INSERT INTO users (name,email,phone,password,role_id) VALUES (?,?,?,?,1)`,
      [name, email, phone, hash]
    );
    res.json({ message: "Registration Successful" });
  } catch (err) {
    res.status(400).json({ message: "Email already exists" });
  }
});

// Login
app.post("/api/auth/login", async (req, res) => {
  const { username, password } = req.body;

  try {
    const [rows] = await db.query(
      `SELECT users.id, users.password, roles.name as role
       FROM users
       JOIN roles ON users.role_id = roles.id
       WHERE users.email = ?`,
      [username]
    );

    if (rows.length === 0)
      return res.status(401).json({ message: "Invalid credentials" });

    const user = rows[0];
    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch)
      return res.status(401).json({ message: "Invalid credentials" });

    // JWT token
    const token = jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, {
      expiresIn: "8h",
    });

    res.json({
      message: "Login successful",
      user_id: user.id,
      role: user.role,
      token,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

/* ============================
   MIDDLEWARE
============================ */
const verifyToken = (req, res, next) => {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) return res.status(401).json({ message: "Unauthorized" });

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(403).json({ message: "Forbidden" });
  }
};

const verifyRole = (role) => (req, res, next) => {
  if (req.user.role !== role)
    return res.status(403).json({ message: "Forbidden" });
  next();
};


app.post("/api/books", verifyToken, verifyRole("employee"), async (req, res) => {
  try {
    const { title, author, Isbn, quantity } = req.body;

    if (!title || !author || !Isbn || !quantity || quantity < 1) {
      return res.status(400).json({ message: "Title, author, Isbn and quantity are required" });
    }

    await db.query(
      "INSERT INTO books (title, author, Isbn, quantity) VALUES (?, ?, ?, ?)",
      [title, author, Isbn, quantity]
    );

    res.json({ message: "Book added successfully" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

/* ============================
   ADMIN CREATE USER (EMPLOYEE / ADMIN)
============================ */
app.post("/api/admin/create-user",
  verifyToken,
  verifyRole("admin"),
  async (req, res) => {
    const { name, email, phone, password, role } = req.body;

    try {
      if (!["employee", "admin"].includes(role))
        return res.status(400).json({ message: "Invalid role" });

      const roleId = role === "employee" ? 2 : 3;
      const hashedPassword = await bcrypt.hash(password, 10);

      await db.query(
        `INSERT INTO users (name,email,phone,password,role_id)
         VALUES (?,?,?,?,?)`,
        [name, email, phone, hashedPassword, roleId]
      );

      res.json({ message: `${role} created successfully` });
    } catch (err) {
      console.error(err);
      res.status(400).json({ message: "Email already exists" });
    }
  }
);

app.get("/api/books", async (req, res) => {
  try {
    const [books] = await db.query("SELECT * FROM books");
    res.json(books);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

// GET rental application status for logged-in user
app.get("/api/rentals/:user_id", async (req, res) => {
  const { user_id } = req.params;

  try {
    const [rows] = await db.query(
      `
      SELECT 
        rentals.id,
        books.title AS book_title,
        rentals.status,
        rentals.created_at
      FROM rentals
      JOIN books ON books.id = rentals.book_id
      WHERE rentals.user_id = ?
      ORDER BY rentals.created_at DESC
      `,
      [user_id]
    );

    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to fetch rentals" });
  }
});

/* ============================
   RENTALS
============================ */
// POST rental request
app.post("/api/rentals", verifyToken, async (req, res) => {
  const { book_id } = req.body;
  const user_id = req.user.id; // secure, from token

  if (!book_id) return res.status(400).json({ message: "Book ID is required" });

  try {
    // Check if book exists and quantity > 0
    const [books] = await db.query("SELECT * FROM books WHERE id = ?", [book_id]);
    if (books.length === 0) return res.status(404).json({ message: "Book not found" });
    if (books[0].quantity < 1) return res.status(400).json({ message: "Book out of stock" });

    // Insert rental request
    await db.query("INSERT INTO rentals (user_id, book_id) VALUES (?, ?)", [user_id, book_id]);
    res.json({ message: "Rental request submitted successfully" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

// GET all pending rental requests (Admin / Employee)
app.get("/api/rentals", async (req, res) => {
  try {
    const [rows] = await db.query(`
      SELECT 
        rentals.id,
        users.name AS user,
        books.title AS book,
        rentals.status,
        rentals.created_at
      FROM rentals
      JOIN users ON users.id = rentals.user_id
      JOIN books ON books.id = rentals.book_id
      WHERE rentals.status = 'pending'
      ORDER BY rentals.created_at ASC
    `);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to fetch rental requests" });
  }
});

// EMPLOYEE: View books rented but NOT returned
app.get("/api/employee/not-returned",
  verifyToken,
  verifyRole("employee"),
  async (req, res) => {
    try {
      const [rows] = await db.query(`
        SELECT
          rentals.id AS rental_id,
          books.title,
          books.author,
          books.Isbn,
          users.name AS customer_name,
          users.email AS customer_email,
          rentals.created_at
        FROM rentals
        JOIN books ON books.id = rentals.book_id
        JOIN users ON users.id = rentals.user_id
        WHERE rentals.status = 'approved'
        ORDER BY rentals.created_at DESC
      `);

      res.json(rows);
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: "Failed to fetch not-returned books" });
    }
  }
);
 // SEARCH CUSTOMERS (Employee / Admin)
// SEARCH CUSTOMERS (Single search input)
app.get("/api/customers/search",
  verifyToken,
  async (req, res) => {
    const { q } = req.query;

    if (!q) {
      return res.status(400).json({ message: "Search query required" });
    }

    try {
      const [rows] = await db.query(
        `
        SELECT id, name, email, phone
        FROM users
        WHERE role_id = 1
          AND (
            name LIKE ?
            OR email LIKE ?
            OR phone LIKE ?
          )
        `,
        [`%${q}%`, `%${q}%`, `%${q}%`]
      );

      res.json(rows);
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: "Search failed" });
    }
  }
);


app.put("/api/rentals/:id", async (req, res) => {
  const { status } = req.body; // approved | rejected
  const rentalId = req.params.id;

  const connection = await db.getConnection(); // dedicated connection for transaction
  try {
    await connection.beginTransaction();

    // Lock rental row + corresponding book row to prevent race conditions
    const [rows] = await connection.query(`
      SELECT r.id AS rental_id, r.status, b.id AS book_id, b.quantity
      FROM rentals r
      JOIN books b ON r.book_id = b.id
      WHERE r.id = ?
      FOR UPDATE
    `, [rentalId]);

    if (rows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ message: "Rental not found" });
    }

    const rental = rows[0];

    // Prevent double approval/rejection
    if (rental.status !== "pending") {
      await connection.rollback();
      return res.status(400).json({ message: "Rental already processed" });
    }

    // If approving, check quantity first
    if (status === "approved") {
      if (rental.quantity < 1) {
        await connection.rollback();
        return res.status(400).json({ message: "Book out of stock" });
      }

      // Deduct quantity safely
      await connection.query(
        "UPDATE books SET quantity = quantity - 1 WHERE id = ?",
        [rental.book_id]
      );
    }

    // Update rental status
    await connection.query(
      "UPDATE rentals SET status = ? WHERE id = ?",
      [status, rentalId]
    );

    // Return a book
    await connection.commit();
    res.json({ message: `Rental ${status}` });
  } catch (err) {
    await connection.rollback();
    console.error(err);
    res.status(500).json({ message: "Error updating rental" });
  } finally {
    connection.release();
  }
});
app.post("/api/rentals/return", verifyToken, async (req, res) => {
  const { rental_id } = req.body;
  const userId = req.user.id; 

  if (!rental_id) return res.status(400).json({ message: "Rental ID required" });

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    // Lock rental + book rows
    const [rows] = await connection.query(`
      SELECT r.id, r.status, b.id AS book_id
      FROM rentals r
      JOIN books b ON r.book_id = b.id
      WHERE r.id = ? AND r.user_id = ?
      FOR UPDATE
    `, [rental_id, userId]);

    if (rows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ message: "Rental not found or not yours" });
    }

    const rental = rows[0];

    if (rental.status !== "approved") {
      await connection.rollback();
      return res.status(400).json({ message: "Cannot return this book" });
    }

    await connection.query(
      `UPDATE rentals SET status = 'returned' WHERE id = ?`,
      [rental_id]
    );

    await connection.query(
      `UPDATE books SET quantity = quantity + 1 WHERE id = ?`,
      [rental.book_id]
    );

    await connection.commit();
    res.json({ message: "Book returned successfully" });
  } catch (err) {
    await connection.rollback();
    console.error(err); // This will show the actual error in your backend console
    res.status(500).json({ message: "Failed to return book" });
  } finally {
    connection.release();
  }
});

// ADMIN: Search books
app.get("/api/admin/books/search",
  verifyToken,
  verifyRole("admin"),
  async (req, res) => {
    const { q } = req.query;

    if (!q) {
      return res.status(400).json({ message: "Search query required" });
    }

    try {
      const [books] = await db.query(
        `
        SELECT id, title, author, Isbn, quantity
        FROM books
        WHERE
          title LIKE ?
          OR author LIKE ?
          OR Isbn LIKE ?
        `,
        [`%${q}%`, `%${q}%`, `%${q}%`]
      );

      res.json(books);
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: "Book search failed" });
    }
  }
);


// DELETE BOOK (Admin only)
app.delete("/api/admin/books/:id",
  verifyToken,
  verifyRole("admin"),
  async (req, res) => {
    const bookId = req.params.id;

    try {
      const [active] = await db.query(
        `SELECT id FROM rentals WHERE book_id = ? AND status = 'approved'`,
        [bookId]
      );

      if (active.length > 0) {
        return res.status(400).json({
          message: "Cannot delete book. It is currently rented.",
        });
      }

      // First, delete rentals referencing this book
await db.query("DELETE FROM rentals WHERE book_id = ?", [bookId]);

// Then, delete the book itself
const [result] = await db.query("DELETE FROM books WHERE id = ?", [bookId]);


      if (result.affectedRows === 0) {
        return res.status(404).json({ message: "Book not found" });
      }

      res.json({ message: "Book deleted successfully" });
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: "Delete failed" });
    }
  }
);


/* ============================
   SERVER
============================ */
app.listen(PORT, () => {
  console.log(`🚀 Server running at http://localhost:${PORT}`);
});
