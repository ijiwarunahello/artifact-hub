import { EventEmitter } from "node:events";
import type { StoreEvent } from "../store/interface.js";

export class EventBus extends EventEmitter {
  emitArtifact(event: StoreEvent): void {
    this.emit("artifact", event);
  }

  onArtifact(listener: (event: StoreEvent) => void): () => void {
    this.on("artifact", listener);
    return () => this.off("artifact", listener);
  }
}
