declare module '@lichess-org/vosk-browser/dist/vosk.worker.js' {
  export interface VoskRecognizer {
    /** Puts a time on every word in Result and FinalResult. */
    SetWords(on: boolean): void
    AcceptWaveform(ptr: number, samples: number): boolean
    Result(): string
    PartialResult(): string
    FinalResult(): string
    delete(): void
  }
  export interface VoskModule {
    FS: {
      mkdirTree(path: string): void
      writeFile(path: string, data: Uint8Array): void
      unlink(path: string): void
    }
    HEAPF32: Float32Array
    _malloc(bytes: number): number
    _free(ptr: number): void
    Recognizer: new (model: unknown, rate: number, phrases: string) => VoskRecognizer
    downloadAndExtract(url: string, path: string): Promise<void>
    syncFilesystem(fromHost: boolean): Promise<void>
  }
  export class RecognizerWorker {
    module: VoskModule
    model: unknown
    logger: { setLogLevel(level: number): void }
    load(modelUrl: string, wasmUrl: string): Promise<boolean>
  }
}
