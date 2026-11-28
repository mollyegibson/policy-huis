import { Prompt } from "effect/ai"

/** Anthropic's ephemeral cache breakpoint: the prompt up to and including the marked block may be cached. */
const BREAKPOINT = { anthropic: { cacheControl: { type: "ephemeral" } } } as const

/** The message with Anthropic's breakpoint added to its options, rebuilt as a message of the same role. */
const marked = (message: Prompt.Message): Prompt.Message => {
  const options = { ...message.options, ...BREAKPOINT }
  switch (message.role) {
    case "system":
      return Prompt.makeMessage("system", { content: message.content, options })
    case "user":
      return Prompt.makeMessage("user", { content: message.content, options })
    case "assistant":
      return Prompt.makeMessage("assistant", { content: message.content, options })
    case "tool":
      return Prompt.makeMessage("tool", { content: message.content, options })
  }
}

/**
 * The prompt with cache breakpoints for Anthropic: on the last system message, so the tools and instructions every
 * question shares are cached, and on the last message, so each step reads the previous steps from the cache and only
 * its new tool results are fresh input. Other providers ignore Anthropic's options.
 */
export const withCacheBreakpoints = (prompt: Prompt.Prompt): Prompt.Prompt => {
  const messages = prompt.content
  const lastSystem = messages.findLastIndex((message) => message.role === "system")
  const last = messages.length - 1
  return Prompt.fromMessages(
    messages.map((message, index) => (index === lastSystem || index === last ? marked(message) : message))
  )
}
