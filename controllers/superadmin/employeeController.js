const Employee = require("../../models/superadmin/employeeModel");
const { reserveBusinessId, claimBusinessId, releaseBusinessId } = require("../../utils/businessIds");

const employeeIdOptions = { namespace: "employee", prefix: "EMP", model: Employee, field: "employeeId" };

exports.reserveEmployeeId = async (req, res) => {
  try {
    const reservation = await reserveBusinessId(employeeIdOptions);
    res.set("Cache-Control", "no-store");
    return res.status(201).json({
      success: true,
      employeeId: reservation.value,
      reservationToken: reservation.token,
    });
  } catch (error) {
    console.error("Reserve employee ID error:", error);
    return res.status(500).json({ success: false, message: "Failed to reserve employee ID" });
  }
};

// Create Employee
exports.createEmployee = async (req, res) => {
  let claimedToken;
  try {
    const {
      name,
      department,
      designation,
      email,
      mobile,
      location,
      employmentType,
      status,
      joiningDate,
      reservationToken,
    } = req.body;

    if (!name || !email || !mobile) {
      return res.status(400).json({
        success: false,
        message: "Name, email and mobile are required",
      });
    }

    const existingEmployee = await Employee.findOne({
      email: email.toLowerCase().trim(),
    });

    if (existingEmployee) {
      return res.status(400).json({
        success: false,
        message: "Employee with this email already exists",
      });
    }

    const token = reservationToken === undefined
      ? (await reserveBusinessId(employeeIdOptions)).token
      : reservationToken;
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
      return res.status(400).json({ success: false, message: "Invalid employee ID reservation" });
    }
    const reservation = await claimBusinessId(employeeIdOptions.namespace, token);
    if (!reservation) {
      return res.status(409).json({ success: false, message: "Employee ID reservation is unavailable" });
    }
    claimedToken = token;

    const employee = await Employee.create({
      employeeId: reservation.value,
      name,
      department,
      designation,
      email,
      mobile,
      location,
      employmentType,
      status,
      joiningDate,
    });
    claimedToken = undefined;

    res.status(201).json({
      success: true,
      message: "Employee created successfully",
      employee,
    });
  } catch (error) {
    if (claimedToken) {
      try {
        await releaseBusinessId(employeeIdOptions.namespace, claimedToken);
      } catch (releaseError) {
        console.error("Release employee ID reservation error:", releaseError);
      }
    }
    console.error("Create employee error:", error);

    res.status(500).json({
      success: false,
      message: error.message || "Failed to create employee",
    });
  }
};

// Get All Employees
exports.getEmployees = async (req, res) => {
  try {
    const employees = await Employee.find().sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      count: employees.length,
      employees,
    });
  } catch (error) {
    console.error("Get employees error:", error);

    res.status(500).json({
      success: false,
      message: error.message || "Failed to fetch employees",
    });
  }
};

// Get Single Employee
exports.getEmployeeById = async (req, res) => {
  try {
    const employee = await Employee.findById(req.params.id);

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found",
      });
    }

    res.status(200).json({
      success: true,
      employee,
    });
  } catch (error) {
    console.error("Get employee error:", error);

    res.status(500).json({
      success: false,
      message: error.message || "Failed to fetch employee",
    });
  }
};

// Update Employee
exports.updateEmployee = async (req, res) => {
  try {
    const employee = await Employee.findById(req.params.id);

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found",
      });
    }

    if (req.body.email) {
      const existingEmployee = await Employee.findOne({
        email: req.body.email.toLowerCase().trim(),
        _id: { $ne: req.params.id },
      });

      if (existingEmployee) {
        return res.status(400).json({
          success: false,
          message: "Another employee with this email already exists",
        });
      }
    }

    const allowedFields = [
      "name",
      "department",
      "designation",
      "email",
      "mobile",
      "location",
      "employmentType",
      "status",
      "joiningDate",
    ];

    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined) {
        employee[field] = req.body[field];
      }
    });

    await employee.save();

    res.status(200).json({
      success: true,
      message: "Employee updated successfully",
      employee,
    });
  } catch (error) {
    console.error("Update employee error:", error);

    res.status(500).json({
      success: false,
      message: error.message || "Failed to update employee",
    });
  }
};

// Delete Employee
exports.deleteEmployee = async (req, res) => {
  try {
    const employee = await Employee.findById(req.params.id);

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found",
      });
    }

    await Employee.findByIdAndDelete(req.params.id);

    res.status(200).json({
      success: true,
      message: "Employee deleted successfully",
    });
  } catch (error) {
    console.error("Delete employee error:", error);

    res.status(500).json({
      success: false,
      message: error.message || "Failed to delete employee",
    });
  }
};