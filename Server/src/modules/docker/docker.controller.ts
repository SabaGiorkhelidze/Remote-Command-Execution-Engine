import { IDockerService } from "../../Interfaces/IDockerService";
import { Request, Response } from "express";
import { startContainerTypes } from "../../types/dockerTypes";

const DEFAULT_LOG_TAIL = 100;
const MAX_LOG_TAIL = 10000;

export class DockerController {

  constructor(private dockerService: IDockerService) {}

  startContainerController = async (request: Request, response: Response) => {
    const { container, image, cmd, ports } =
      request.body as startContainerTypes;

    try {
      const created = await this.dockerService.startContainer(
        image,
        container,
        cmd,
        ports
      );
      response.json({ message: "Container started", id: created.id });
    } catch (err) {
      console.error(err);
      response.status(500).json({ error: "Failed to start container" });
    }
  };

  getAllContainerController = async (request: Request, response: Response) => {
    try {
      const listOfContainers = await this.dockerService.getAllContainers();
      response.status(200).json({ success: true, listOfContainers });
    } catch (error) {
      console.error(error);
      response
        .status(500)
        .json({ error: `Failed to fetch containers, with error ${error}` });
    }
  };

  getContainerLogsController = async (request: Request, response: Response) => {
    const { id } = request.params;
    const rawTail = request.query.tail;
    let tail = DEFAULT_LOG_TAIL;
    if (rawTail !== undefined) {
      tail = typeof rawTail === "string" && /^\d+$/.test(rawTail) ? Number(rawTail) : 0;
      if (tail < 1 || tail > MAX_LOG_TAIL) {
        response.status(400).json({ error: `tail must be an integer between 1 and ${MAX_LOG_TAIL}` });
        return;
      }
    }

    try {
      const logs = await this.dockerService.getLogsFromContainerById(id, tail);
      response.status(200).json({ success: true, id, tail, logs });
    } catch (error) {
      if ((error as { statusCode?: number }).statusCode === 404) {
        response.status(404).json({ error: `Container '${id}' not found` });
        return;
      }
      console.error(error);
      response.status(500).json({ error: "Failed to fetch container logs" });
    }
  };

  getContainerByIdController = async (request: Request, response: Response) => {
    const { id } = request.params;
    try {
      const containerInfo = await this.dockerService.getContainerById(id);
      response.status(200).json({ success: true, containerInfo });
    } catch (error) {
      console.error(error);
      response
        .status(500)
        .json({ error: `error while fetching container, error ${error}` });
    }
  };
}
