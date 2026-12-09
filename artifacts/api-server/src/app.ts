import express, { type Express } from "express";
import { databaseEnvironmentMiddleware } from "./lib/database-environment";
import cors from "cors";
import { clerkMiddleware } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import pinoHttp from "pino-http";
import router from "./routes";
import {
  CLERK_PROXY_PATH,
  clerkProxyMiddleware,
  getClerkProxyHost,
} from "./middlewares/clerkProxyMiddleware";
import { logger } from "./lib/logger";
import productionAccessRouter from "./routes/productionAccess";
import projectAdminRouter from "./routes/project-admin";
import demoRequestsRouter from "./routes/demo-requests";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());
app.use(cors({ credentials: true, origin: true }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(
  clerkMiddleware((req) => ({
    publishableKey: publishableKeyFromHost(
      getClerkProxyHost(req) ?? "",
      process.env.CLERK_PUBLISHABLE_KEY,
    ),
  })),
);

// The public demo form is independent of company and database environment context.
app.use("/api", demoRequestsRouter);

// Project administration is identity-provider scoped, not tenant- or
// database-environment scoped. It must run before environment and employee
// access middleware.
app.use("/api/project-admin", projectAdminRouter);
app.use("/api", databaseEnvironmentMiddleware);
app.use("/api/production", productionAccessRouter);
app.use("/api", router);

export default app;
