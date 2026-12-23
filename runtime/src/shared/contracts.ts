export interface StructuredError {
  code: string;
  message: string;
  jsonPointer?: string;
  hint?: string;
  retryable: boolean;
}

export interface ProjectEnvelope<T = unknown> {
  project: T;
  digest: string;
  lockState: 'missing' | 'current' | 'stale';
}
