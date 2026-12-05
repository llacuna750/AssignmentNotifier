import { Router } from "express";
import {
  getSubjects,
  createSubjects,
  updateSubject,
  deleteSubject,
} from "./subject.controller.js";
import authorize, { requireStaff } from "../../middleware/auth.middleware.js";
const subjectRouter = Router();

subjectRouter.get("", authorize, requireStaff, getSubjects);
subjectRouter.post("", authorize, requireStaff, createSubjects);
subjectRouter.put("/:id", authorize, requireStaff, updateSubject);
subjectRouter.delete("/:id", authorize, requireStaff, deleteSubject);

export default subjectRouter;
