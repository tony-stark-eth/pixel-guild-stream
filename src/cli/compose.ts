import path from "node:path";
import { stringify } from "yaml";
import type { LoadedConfig } from "../config/load.ts";

export interface ComposeOptions {
  configFile: string;
  uid: number;
  gid: number;
}

export function buildCompose(loaded: LoadedConfig, opts: ComposeOptions): string {
  const port = loaded.config.listen.port;
  const volumes: string[] = [
    `${path.resolve(opts.configFile)}:/config/stream.config.yaml:ro`,
    `${loaded.stateDir}:/state`,
  ];
  const tmpfs: string[] = [];
  for (const p of loaded.projects) {
    volumes.push(`${path.join(loaded.transcriptsDir, p.slug)}:/transcripts/${p.slug}:ro`);
    tmpfs.push(`/transcripts/${p.slug}/memory`);
  }
  tmpfs.push("/tmp");
  const doc = {
    services: {
      ccstream: {
        build: { context: ".", dockerfile: "Dockerfile" },
        user: `${opts.uid}:${opts.gid}`,
        read_only: true,
        cap_drop: ["ALL"],
        security_opt: ["no-new-privileges:true"],
        labels: ["com.centurylinklabs.watchtower.enable=false"],
        environment: [
          "CCSTREAM_IN_CONTAINER=1",
          "CCSTREAM_STATE_DIR=/state",
          "CCSTREAM_TRANSCRIPTS_DIR=/transcripts",
          "GITHUB_TOKEN",
        ],
        ports: [`127.0.0.1:${port}:${port}`],
        volumes,
        tmpfs,
        restart: "unless-stopped",
      },
    },
  };
  return stringify(doc);
}
