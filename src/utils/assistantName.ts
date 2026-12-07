import { createContext, useContext } from 'react';

/** The default name, used when the user hasn't named their assistant. */
export const DEFAULT_ASSISTANT_NAME = 'Hollo';

/** The name the user gave their assistant (trimmed), or "Hollo" when none is set. */
export function assistantNameOf(state?: { assistantName?: string } | null): string {
  return state?.assistantName?.trim() || DEFAULT_ASSISTANT_NAME;
}

/** The assistant's display name, provided once at the app root. */
export const AssistantNameContext = createContext<string>(DEFAULT_ASSISTANT_NAME);

/** The assistant's display name for UI copy that refers to the assistant as someone. */
export function useAssistantName(): string {
  return useContext(AssistantNameContext);
}
