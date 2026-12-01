import { Container, Stack } from "@mui/material"

import { citiesLabel } from "./cities/cities.ts"
import { useCityChoice } from "./cities/useCityChoice.ts"
import { Answer } from "./components/Answer.tsx"
import { AnswerFooter } from "./components/AnswerFooter.tsx"
import { CityChoice } from "./components/CityChoice.tsx"
import { Lookups } from "./components/Lookups.tsx"
import { ModelChoice } from "./components/ModelChoice.tsx"
import { Notices } from "./components/Notices.tsx"
import { PageHeader } from "./components/PageHeader.tsx"
import { QuestionForm } from "./components/QuestionForm.tsx"
import { Sources } from "./components/Sources.tsx"
import { useComparison } from "./dashboard/useComparison.ts"
import { modelLabel } from "./models/models.ts"
import { useModelChoice } from "./models/useModelChoice.ts"
import { useAsk } from "./questions/useAsk.ts"

export const App = () => {
  const { state, streaming, notices, ask, stop } = useAsk()
  const { offered, model, choose, unavailable } = useModelChoice()
  const city = useCityChoice()
  const { state: comparison } = useComparison()
  return (
    <Container maxWidth="md" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <PageHeader
          title="Housing Policy Assistant"
          subtitle="Housing law, policy, and climate data for San Francisco and Amsterdam, with every claim cited."
          primary={{ label: "See how the models compare", href: "/dashboard" }}
        />
        <QuestionForm
          streaming={streaming}
          canAsk={city.cities !== null}
          label={
            city.cities === null
              ? "Ask about housing policy"
              : `Ask about housing in ${citiesLabel(city.offered, city.cities)}`
          }
          onAsk={(question) => {
            if (city.cities !== null) ask(question, city.cities, model)
          }}
          onStop={stop}
          beside={
            <Stack spacing={1}>
              <CityChoice
                offered={city.offered}
                cities={city.cities}
                unavailable={city.unavailable}
                disabled={streaming}
                onToggle={city.toggle}
              />
              <ModelChoice
                offered={offered}
                model={model}
                unavailable={unavailable}
                disabled={streaming}
                onChoose={choose}
              />
            </Stack>
          }
        />
        {state !== null && <Lookups lookups={state.lookups} finished={state.complete !== null} />}
        {state !== null && <Answer answer={state.answer} citations={state.citations} />}
        {state?.complete != null && (
          <AnswerFooter
            model={state.complete.model}
            label={modelLabel(offered, state.complete.model.configuration)}
            cities={citiesLabel(city.offered, state.complete.cities)}
            energy={state.complete.energy}
            evaluationMeanWh={
              comparison.status === "ready"
                ? (comparison.comparison.runs.find((run) => run.configuration === state.complete?.model.configuration)
                    ?.energy?.perAnswer.wh ?? null)
                : null
            }
          />
        )}
        {state !== null && <Sources answer={state.answer} citations={state.citations} />}
        <Notices notices={notices} />
      </Stack>
    </Container>
  )
}
