/**
 *
 * * Assignment Routes
 *
 */
import { Router } from "express";
import {
  addAssignment,
  deleteAssignment,
  getAll,
} from "./assignment.controller.js";

import authorize from "../../middleware/auth.middleware.js";
import { deleteByIdForUser } from "./assignment.repository.js";

const assignmentRouter = Router();

assignmentRouter.get("/", authorize, getAll);
assignmentRouter.post("/", authorize, addAssignment);
assignmentRouter.delete("/:id", authorize, deleteAssignment);

export default assignmentRouter;
