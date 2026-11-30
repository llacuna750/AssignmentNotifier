import { Router } from "express";
import {
  getSubjects,
  createSubjects,
  updateSubject,
  deleteSubject,
} from "./subject.controller.js";
import authorize from "../../middleware/auth.middleware.js";
const subjectRouter = Router();

subjectRouter.get("", authorize, getSubjects);
subjectRouter.post("", authorize, createSubjects);
subjectRouter.put("/:id", authorize, updateSubject);
subjectRouter.delete("/:id", authorize, deleteSubject);

export default subjectRouter;
