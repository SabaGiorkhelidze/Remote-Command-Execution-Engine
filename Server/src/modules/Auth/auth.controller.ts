import { Request, Response } from "express";
import { IUserService } from "../../Interfaces/IUserService";
import { generateToken } from "../../middlewares/token.middleware";

export class AuthController {
  constructor(private userService: IUserService) {}

  login = async (request: Request, response: Response): Promise<void> => {
    const { username, password } = request.body ?? {};

    if (typeof username !== "string" || !username || typeof password !== "string" || !password) {
      response.status(400).json({ error: "username and password are required" });
      return;
    }

    try {
      const user = await this.userService.authenticate(username, password);
      if (!user) {
        response.status(401).json({ error: "Invalid username or password" });
        return;
      }
      response.status(200).json({ token: generateToken(user.userId, user.username, user.role) });
    } catch {
      response.status(500).json({ error: "Login failed" });
    }
  };
}
