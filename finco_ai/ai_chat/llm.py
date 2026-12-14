"""The chat model behind the agent. Any LangChain chat model with tool calling works: change
get_chat_model() to use Claude, Ollama or another provider."""

import openai
from django.conf import settings
from langchain_openai import ChatOpenAI


class LLMUnavailable(Exception):
    """The model could not be reached or refused the request (network, timeout, bad key, quota)."""


# Errors from the model call that mean "try again later", not a bug. Every OpenAI SDK error
# (connection, timeout, 4xx/5xx status) inherits from openai.APIError.
LLM_ERRORS = (openai.APIError, ConnectionError, TimeoutError)


def get_chat_model():
    # No temperature: newer OpenAI models only take their default. The tools enforce the rules anyway.
    return ChatOpenAI(
        model=settings.OPENAI_MODEL,
        api_key=settings.OPENAI_API_KEY or None,
        base_url=settings.OPENAI_BASE_URL or None,
        timeout=settings.OPENAI_TIMEOUT,
    )
