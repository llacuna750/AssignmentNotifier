/**
 *
 *
 * ? Responsibility: Handle business logic and validation.
 *
 *
 *
 */
import userRepository from "./user.repository.js";
import createError from "../helper/errorNamer.js";

async function showAll() {
  const users = await userRepository.findAll();
  return users;
}

async function findUserbyID(id) {
  const user = await userRepository.findById(id);
  if (!user) {
    throw createError("User not found 🥺", 404);
  }
  return user;
}

async function changeRole(id, role) {
  if (!["admin", "staff"].includes(role)) {
    throw createError("Role must be Admin or Staff.", 400);
  }

  const result = await userRepository.updateRole(id, role);
  if (!result) throw createError("User not found.", 404);
  if (result.lastAdmin) {
    throw createError("The last Admin account cannot be changed to Staff.", 409);
  }
  return result.user;
}

export default { showAll, findUserbyID, changeRole };
