"""Generic decorator-based RegistryBase[T] adapted from open-jarvis/OpenJarvis.

Provides isolated typed registries for inference engines, specialist agents,
memory backends, and MCP tools without modifying factory switches.
"""

from __future__ import annotations

from typing import Callable, Dict, Generic, List, Tuple, TypeVar

T = TypeVar("T")


class RegistryBase(Generic[T]):
    """Generic typed registry with isolated storage per subclass."""

    _registry: Dict[str, T]

    def __init_subclass__(cls, **kwargs: object) -> None:
        super().__init_subclass__(**kwargs)
        cls._registry = {}

    @classmethod
    def register(cls, key: str) -> Callable[[T], T]:
        def decorator(item: T) -> T:
            cls._registry[key] = item
            return item

        return decorator

    @classmethod
    def register_value(cls, key: str, value: T) -> None:
        cls._registry[key] = value

    @classmethod
    def get(cls, key: str) -> T:
        if key not in cls._registry:
            raise KeyError(f"{cls.__name__} missing key '{key}'")
        return cls._registry[key]

    @classmethod
    def contains(cls, key: str) -> bool:
        return key in cls._registry

    @classmethod
    def keys(cls) -> List[str]:
        return list(cls._registry.keys())

    @classmethod
    def items(cls) -> List[Tuple[str, T]]:
        return list(cls._registry.items())

    @classmethod
    def clear(cls) -> None:
        cls._registry.clear()


class EngineRegistry(RegistryBase[type]):
    """Registered local LLM inference backends (Ollama, vLLM, fallback)."""


class AgentRegistry(RegistryBase[type]):
    """Registered specialist swarm agents."""


class MemoryRegistry(RegistryBase[type]):
    """Registered offline vector memory backends."""


class ToolRegistry(RegistryBase[object]):
    """Registered native MCP tools and automation plugins."""
