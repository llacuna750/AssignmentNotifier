import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import { router as productsRouter } from "./routes/products.js";
import { router as messagesRouter } from "./routes/messages.js";
import * as assignmentController from "./modules/assignments/assignment.controller.js";
import authRouter from "./modules/auth/auth.routes.js";
import errorMiddleware from "./middleware/errorMiddleware.js";
import logRequest from "./middleware/logRequest.js";
import { userRouter } from "./modules/users/user.routes.js";
import arcjetMiddleware from "./middleware/arcjet.middleware.js";
import authorize from "./middleware/auth.middleware.js";
import subjectRouter from "./modules/subjects/subject.routes.js";
import cookieParser from "cookie-parser";
import assignmentRouter from "./modules/assignments/assignment.routes.js";
import messengerRouter from "./modules/messenger/messenger.routes.js";
import messengerWebhookRouter from "./modules/messenger/messenger.webhook.routes.js";
import { startMessengerReminderWorker } from "./modules/messenger/messenger.reminder.worker.js";
import { requireAdmin } from "./middleware/auth.middleware.js";
import auditRouter from "./modules/audit/audit.routes.js";
import backupRouter from "./modules/backup/backup.routes.js";
import inputGuard from "./middleware/inputGuard.middleware.js";

const app = express();

// Set TRUST_PROXY=1 only when the app is behind one trusted reverse proxy.
app.set("trust proxy", process.env.TRUST_PROXY === "1" ? 1 : false);

// Allow the deployed app origin and local development origins.
const allowedOrigins = new Set(
  [
    process.env.APP_URL,
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5500",
    "http://127.0.0.1:5500",
  ]
    .filter(Boolean)
    .map((origin) => new URL(origin).origin),
);

app.use(
  cors({
    origin(origin, callback) {
      callback(null, !origin || allowedOrigins.has(origin));
    },
    // Allow the browser to send and receive the auth cookie on API requests.
    // Frontend fetch calls must also set credentials: "include".
    credentials: true,
  }),
);

// Parse cookies before protected page routes check for an authenticated user.
app.use(cookieParser());

const serverDir = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(serverDir, "../client");

app.use(
  "/node_modules/hover.css",
  express.static(path.resolve(serverDir, "../node_modules/hover.css")),
);

// Serve optional subject logos saved by the authenticated subject endpoint.
app.use("/uploads", express.static(path.resolve(serverDir, "uploads")));

// Messenger needs its raw request body for X-Hub-Signature-256 validation.
// Mount this before express.json() consumes the request stream.
app.use("/webhooks/messenger", messengerWebhookRouter);

const guardPage = (fileName) => (req, res, next) => {
  // If authorize sends a 401, redirect browser page requests to login.html instead of JSON
  const origStatus = res.status.bind(res);
  res.status = (code) => {
    if (code === 401) {
      res.redirect("/login.html");
      return {
        json: () => res,
        send: () => res,
      };
    }
    return origStatus(code);
  };

  authorize(req, res, next);
};

app.get(["/", "/index.html"], guardPage("index.html"), (req, res) => {
  res.sendFile(path.join(clientDir, "index.html"));
});

app.get("/admin.html", guardPage("admin.html"), requireAdmin, (req, res) => {
  res.sendFile(path.join(clientDir, "admin.html"));
});

// Serve static assets (login.html, signup.html, CSS, JS, etc.)
app.use(express.static(clientDir));

// Middleware to parse JSON bodies, including resized subject logo data URLs.
app.use(express.json({ limit: "7mb" }));
app.use(express.urlencoded({ extended: false }));

// Middleware to log incoming requests
app.use(logRequest);
app.use(arcjetMiddleware);
app.use(inputGuard);

// Use the imported routers for specific routes
app.use("/products", productsRouter);

// messages route
app.use("/messages", messagesRouter);

// Path: /api/v1/auth/sign-up (POST)
app.use("/api/v1/auth/", authRouter);

// Path: /api/v1/user  (GET)
app.use("/api/v1/users/", userRouter);
app.use("/api/v1/admin/audit", auditRouter);
app.use("/api/v1/admin/backup", backupRouter);
app.use("/api/v1/messenger/", messengerRouter);

app.use("/api/v1/subjects/", subjectRouter);

app.use("/api/v1/assignments/", assignmentRouter);

// Keep the error handler after all routes so it can handle their errors.
app.use(errorMiddleware);

startMessengerReminderWorker();

app.listen(process.env.PORT || 3000, function () {
  console.log(`Server is running on http://localhost:${process.env.PORT || 3000} 🚀\n`);
});


/*
  {
    app.get("/", (req, res) => {
      res.status(404); //  only one res.send() is will work.
      res.send("<p style='font-size: xx-large';>Hello from Express</p>");
    });
    
    app.get("/about", (req, res) => {
      res.send("Hello this is about.");
    });
    
    app.get("/contact", (req, res) => {
      res.send("Hello this is contact.");
    });
    
    app.get("/message", (req, res) => {
      res.json({ message: "Hello from your express backend 😁" });
    });
    
  }
*/