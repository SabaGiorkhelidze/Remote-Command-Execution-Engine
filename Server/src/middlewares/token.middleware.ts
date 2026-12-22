import jwt from "jsonwebtoken";
import { getJwtSecret } from "../config/env";
import { Role } from "../types/auth";

export const generateToken = (userId: number, username: string, role: Role): string => {
  return jwt.sign({ userId, username, role }, getJwtSecret(), {
    expiresIn: "1h",
    algorithm: "HS256",
  });
};
