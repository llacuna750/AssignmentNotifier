import { Router } from "express";
import { getUsers, getUser, getMe, updateRole, changePassword } from "../users/user.controller.js";
import authorize, { requireAdmin, requireStaff } from "../../middleware/auth.middleware.js";
const userRouter = Router();

userRouter.get("/me", authorize, getMe);
userRouter.patch("/me/password", authorize, requireStaff, changePassword);
userRouter.post("/me/password", authorize, requireStaff, changePassword);
userRouter.get("/", authorize, requireAdmin, getUsers);
userRouter.patch("/:id/role", authorize, requireAdmin, updateRole);
userRouter.get("/:id", authorize, getUser);

export { userRouter };
