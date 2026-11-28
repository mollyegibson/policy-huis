import type { OfferedModels } from "@policyhuis/protocol/QuestionsApi"

/** The configuration to ask with: the viewer's stored choice while the backend still offers it, else the default. */
export const chosenModel = (offered: OfferedModels, stored: string | null): string =>
  offered.models.some((model) => model.configuration === stored) && stored !== null ? stored : offered.default

/** The name an answer's model goes by: its configuration's label when it is offered, else the configuration's key. */
export const modelLabel = (offered: OfferedModels | null, configuration: string): string =>
  offered?.models.find((m) => m.configuration === configuration)?.label ?? configuration
