import { Router } from "express";
import { getMessages } from "../controllers/MessageController.js";
import { verifyToken } from "../middlewares/AuthMiddleware.js";

const messageRoutes = Router();

messageRoutes.get("/:contactId", verifyToken, getMessages);

export default messageRoutes;
