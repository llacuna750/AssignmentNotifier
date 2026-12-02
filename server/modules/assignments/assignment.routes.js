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

import authorize from "../../middleware/auth.middleware.js";

const assignmentRouter = Router();

assignmentRouter.get("/", authorize, getAll);
assignmentRouter.post("/", authorize, addAssignment);
assignmentRouter.put("/:id", authorize, updateAssignment);
assignmentRouter.patch("/:id", authorize, patchAssignment);
assignmentRouter.patch("/:id/activity", authorize, changeAssignmentActivity);
assignmentRouter.delete("/:id", authorize, deleteAssignment);

export default assignmentRouter;
