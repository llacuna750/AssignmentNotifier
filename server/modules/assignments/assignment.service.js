/*
 *
 *
 * Responsibility: Handle business logic and validation.
 *
 *
 */

import * as AssignmentRepository from "./assignment.repository.js";

const createError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;

  return error;
};

// Retrieve all assignments
async function getAllAssignments(userId) {
  return await AssignmentRepository.findAll(userId);
}

// Retrieve assignment by ID
async function getAssignmentById(id, userId) {
  const assignment = await AssignmentRepository.findByIdForUser(id, userId);
  return assignment;
}

async function createAssignment(params, userId) {
  const { title, due_date, subject_id } = params || {};
  const assignmentCreate = await AssignmentRepository.createForUser(
    title,
    due_date,
    subject_id,
    userId,
  );

  if (!assignmentCreate) {
    throw createError("Subject not found for this account.", 404);
  }
  return assignmentCreate;
}

async function deleteAssignmentById(id, userId) {
  const iD = Number(id);
  const isIdExist = (await getAllAssignments(userId)).some(
    (ob) => ob.id === iD,
  );

  if (!isIdExist) {
    throw createError(`ID: ${iD} not found`, 404);
  }

  const assignmentDelete = await AssignmentRepository.deleteByIdForUser(
    id,
    userId,
  );
  return assignmentDelete;
}

export {
  getAllAssignments,
  getAssignmentById,
  createAssignment,
  deleteAssignmentById,
};
