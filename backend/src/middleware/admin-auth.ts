import type { NextFunction, Request, Response } from "express";
import { isDeveloper, isOwner, isStocker, resolveRequestAuth } from "../lib/auth";
import type { Runtime } from "../lib/helpers";

export type AdminAccessRole = "admin_key" | "owner" | "developer" | "stocker";

function setAdminAccessRole(response: Response, role: AdminAccessRole) {
  response.locals.adminAccessRole = role;
}

export function getAdminAccessRole(response: Response) {
  return (response.locals.adminAccessRole ?? null) as AdminAccessRole | null;
}

export function isOwnerLikeAdminAccessRole(role: AdminAccessRole | null) {
  return role === "admin_key" || role === "owner" || role === "developer";
}

export function requireAdminPanelAccess(runtime: Runtime) {
  return async function adminPanelAccessMiddleware(request: Request, response: Response, next: NextFunction) {
    const adminKey = process.env.ADMIN_PANEL_KEY;
    const providedKey = request.headers["x-admin-key"];

    if (adminKey && providedKey === adminKey) {
      setAdminAccessRole(response, "admin_key");
      next();
      return;
    }

    const auth = await resolveRequestAuth(runtime, request);
    if (isOwner(auth)) {
      setAdminAccessRole(response, "owner");
      next();
      return;
    }

    if (isDeveloper(auth)) {
      setAdminAccessRole(response, "developer");
      next();
      return;
    }

    if (isStocker(auth)) {
      setAdminAccessRole(response, "stocker");
      next();
      return;
    }

    response.status(401).json({ message: "Unauthorized" });
  };
}

export function requireOwnerAdminAccess(request: Request, response: Response, next: NextFunction) {
  void request;
  const accessRole = getAdminAccessRole(response);
  if (isOwnerLikeAdminAccessRole(accessRole)) {
    next();
    return;
  }

  response.status(403).json({ message: "Owner access required." });
}

export function requireStockImportAccess(request: Request, response: Response, next: NextFunction) {
  void request;
  const accessRole = getAdminAccessRole(response);
  if (accessRole === "admin_key" || accessRole === "owner" || accessRole === "stocker") {
    next();
    return;
  }

  response.status(403).json({ message: "Stock import access required." });
}
