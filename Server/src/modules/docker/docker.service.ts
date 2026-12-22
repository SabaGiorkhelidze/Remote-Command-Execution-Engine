import Docker from "dockerode";
import { normalizePorts } from "../../utils/normilizePorts";
import { ensureImage } from "../../utils/dockerImageChecker";
import { IDockerService } from "../../Interfaces/IDockerService";
import { demuxDockerLogs, toLogLines } from "../../utils/dockerLogs";

export class DockerService implements IDockerService {

  constructor(private docker: Docker) {}

  async startContainer(
    image: string,
    name: string,
    cmd?: string[],
    ports?: Record<string, string>
  ) {
    const portBindings = normalizePorts(ports);

    await ensureImage(this.docker, image);

    const container = this.docker.createContainer({
      Image: image,
      name: name,
      Cmd: cmd,
      HostConfig: {
        PortBindings: portBindings,
      },
    });

    (await container).start();

    return container;
  }

  async getAllContainers() {
    const infos = await this.docker.listContainers({ all: true });
    return infos.map((i) => ({
      id: i.Id,
      names: i.Names,
      image: i.Image,
      state: i.State,
      status: i.Status,
      ports: i.Ports,
      // labels: i.Labels,
    }));
  }
  async getContainerById(id: string) {
    if (!id) throw new Error("Container ID is required");

    const container = this.docker.getContainer(id);
    const info = await container.inspect();
    return info;
  }

  async getLogsFromContainerById(id: string, tail: number): Promise<string[]> {
    if (!id) throw new Error("Container ID is required");

    const container = this.docker.getContainer(id);
    const info = await container.inspect();
    const raw = await container.logs({
      stdout: true,
      stderr: true,
      timestamps: true,
      tail,
      follow: false,
    });
    // TTY containers return a raw stream; others are multiplexed.
    return toLogLines(info.Config?.Tty ? raw.toString("utf8") : demuxDockerLogs(raw));
  }
}
