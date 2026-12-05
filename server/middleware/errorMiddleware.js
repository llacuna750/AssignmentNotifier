const errorMiddleware = (err, req, res, next) => {
  // Error objects from external APIs or database drivers can carry request data.
  // Log only stable diagnostic codes so submitted credentials never reach logs.
  console.error("Request failed:", err?.code || err?.name || "unexpected");

  const mysqlErrors = {
    ER_DUP_ENTRY: {
      statusCode: 409,
      message: "Record already exists.",
    },

    ER_NO_REFERENCED_ROW_2: {
      statusCode: 400,
      message: "Referenced record does not exist.",
    },

    ER_ROW_IS_REFERENCED_2: {
      statusCode: 409,
      message: "Cannot delete this record because it is being used.",
    },

    ER_BAD_NULL_ERROR: {
      statusCode: 400,
      message: "A required field is missing.",
    },

    ER_DATA_TOO_LONG: {
      statusCode: 400,
      message: "Input value is too long.",
    },
  };
  
  const databaseError = mysqlErrors[err.code];

  const statusCode = databaseError?.statusCode || err.statusCode || 500;

  const message =
    databaseError?.message ||
    (statusCode === 500 ? "Internal Server Error." : err.message);

  const responseBody = {
    success: false,
    message,
  };
  if (Number.isSafeInteger(err.retryAfterSeconds) && err.retryAfterSeconds > 0) {
    responseBody.retryAfterSeconds = err.retryAfterSeconds;
  }

  res.status(statusCode).json(responseBody);
};

export default errorMiddleware;
