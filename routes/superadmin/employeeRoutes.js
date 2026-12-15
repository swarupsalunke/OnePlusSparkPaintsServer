const express = require("express");
const authMiddleware = require("../../middleware/authMiddleware");

const {
  createEmployee,
  reserveEmployeeId,
  getEmployees,
  getEmployeeById,
  updateEmployee,
  deleteEmployee,
} = require("../../controllers/superadmin/employeeController");

const router = express.Router();

router.post("/reserve-id", authMiddleware, reserveEmployeeId);

router.post("/", createEmployee);

router.get("/", getEmployees);

router.get("/:id", getEmployeeById);

router.put("/:id", updateEmployee);

router.delete("/:id", deleteEmployee);

module.exports = router;