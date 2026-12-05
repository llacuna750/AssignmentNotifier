/**
 *
 * * Assignment Routes
 *
 */
import { Router } from "express";
import {
  addAssignment,
  changeAssignmentActivity,
  deleteAssignment,
  getAll,
  patchAssignment,
  updateAssignment,
} from "./assignment.controller.js";

import authorize, { requireStaff } from "../../middleware/auth.middleware.js";

const assignmentRouter = Router();

assignmentRouter.get("/", authorize, requireStaff, getAll);
assignmentRouter.post("/", authorize, requireStaff, addAssignment);
assignmentRouter.put("/:id", authorize, requireStaff, updateAssignment);
assignmentRouter.patch("/:id", authorize, requireStaff, patchAssignment);
assignmentRouter.patch("/:id/activity", authorize, requireStaff, changeAssignmentActivity);
assignmentRouter.delete("/:id", authorize, requireStaff, deleteAssignment);

export default assignmentRouter;
