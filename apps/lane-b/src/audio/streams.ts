export type AudioRole = "mic_presenter" | "mic_qa";

export const ISOLATED_AUDIO_ROLES: readonly AudioRole[] = ["mic_presenter", "mic_qa"];

export const MANDATORY_AUDIO_CONSTRAINTS = {
  echoCancellation: true,
  noiseSuppression: true
} as const;

export interface AudioStreamConfig {
  role: AudioRole;
  constraints: MediaTrackConstraints & typeof MANDATORY_AUDIO_CONSTRAINTS;
}

export function buildPresenterAudioConfig(): AudioStreamConfig {
  return {
    role: "mic_presenter",
    constraints: { ...MANDATORY_AUDIO_CONSTRAINTS }
  };
}

export function buildQaAudioConfig(): AudioStreamConfig {
  return {
    role: "mic_qa",
    constraints: { ...MANDATORY_AUDIO_CONSTRAINTS }
  };
}
