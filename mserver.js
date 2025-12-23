const express = require("express");
const cors = require("cors");
const initDB = require("./initDb");
const rentalRoutes = require("./rentalRoutes");

const app = express();
const PORT = 5000;

app.use(cors({ origin: "http://localhost:5173", credentials: true }));
app.use(express.json());

// Initialize Database
initDB();

// Routes
app.use("/api/rentals", rentalRoutes);

app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
