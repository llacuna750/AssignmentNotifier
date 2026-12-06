/**
 *
 *
 * * Responsibility: Receive HTTP requests,
 * * communicate with the service, and return HTTP responses.
 *
 *
 *
 */

import * as AssignmentService from "./assignment.service.js";
import { recordAuditEvent } from "../audit/audit.service.js";

async function getAll(req, res, next) {
  try {
    const result = await AssignmentService.getAllAssignments(req.user.id);
    return res.status(200).json(result); // Sends the data back to the client
  } catch (error) {
    return next(error);
  }
}

async function getById(req, res, next) {
  try {
    const selectedItem = await AssignmentService.getAssignmentById(
      req.params.id,
      req.user.id,
    );

    if (!selectedItem) {
      return res.status(404).json({
        success: false,
        message: "Assignment not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Assignment found",
      data: selectedItem,
    });
  } catch (error) {
    return next(error);
  }
}

async function addAssignment(req, res, next) {
  try {
    const result = await AssignmentService.createAssignment(
      req.body,
      req.user.id,
    );
    await recordAuditEvent({
      actorUserId: req.user.id,
      action: "assignment.created",
      targetType: "assignment",
      targetId: result.id,
      details: { subjectId: result.subject_id, status: result.status },
      ipAddress: req.ip,
    });

    return res.status(201).json({
      success: true,
      message: "Successfully created an assignment 🎉",
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

async function updateAssignment(req, res, next) {
  try {
    const result = await AssignmentService.updateAssignment(
      req.body,
      req.params.id,
      req.user.id,
    );
    await recordAuditEvent({
      actorUserId: req.user.id,
      action: "assignment.updated",
      targetType: "assignment",
      targetId: result.id,
      details: {
        fields: Object.keys(req.body || {}).filter((field) =>
          ["title", "task_type", "custom_task_type", "due_date", "subject_id", "status", "reminders", "time_zone"].includes(field),
        ),
      },
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "Assignment updated successfully.",
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

async function patchAssignment(req, res, next) {
  try {
    const result = await AssignmentService.updateAssignment(
      req.body,
      req.params.id,
      req.user.id,
      true,
    );
    await recordAuditEvent({
      actorUserId: req.user.id,
      action: "assignment.updated",
      targetType: "assignment",
      targetId: result.id,
      details: {
        fields: Object.keys(req.body || {}).filter((field) =>
          ["title", "task_type", "custom_task_type", "due_date", "subject_id", "status", "reminders", "time_zone"].includes(field),
        ),
      },
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "Assignment updated successfully.",
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

async function changeAssignmentActivity(req, res, next) {
  try {
    const result = await AssignmentService.changeAssignmentActivity(
      req.body,
      req.params.id,
      req.user.id,
    );
    await recordAuditEvent({
      actorUserId: req.user.id,
      action: "assignment.activity_changed",
      targetType: "assignment",
      targetId: result.id,
      details: { action: req.body?.action, status: result.status },
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "Assignment activity updated successfully.",
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

async function deleteAssignment(req, res, next) {
  try {
    await AssignmentService.deleteAssignmentById(
      req.params.id,
      req.user.id,
    );
    await recordAuditEvent({
      actorUserId: req.user.id,
      action: "assignment.deleted",
      targetType: "assignment",
      targetId: req.params.id,
      details: {},
      ipAddress: req.ip,
    });
    
    return res.status(200).json({
      success: true,
      message: "Deleted Successfully",
    });
  } catch (error) {
    return next(error);
  }
}

export {
  getAll,
  getById,
  addAssignment,
  updateAssignment,
  patchAssignment,
  changeAssignmentActivity,
  deleteAssignment,
};
