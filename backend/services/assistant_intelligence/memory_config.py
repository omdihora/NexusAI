import os
from typing import Any


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None or not str(raw).strip():
        return default
    return str(raw).strip().lower() in ('1', 'true', 'yes', 'on')


def get_memory_config() -> dict[str, Any]:
    enable_paid = _env_bool('ENABLE_PAID_APIS', False)
    retention = os.getenv('MEMORY_RETENTION_POLICY', 'until_user_deletion').strip() or 'until_user_deletion'
    return {
        'enable_persistent_memory': _env_bool('ENABLE_PERSISTENT_MEMORY', True),
        'enable_auto_memory_extraction': _env_bool('ENABLE_AUTO_MEMORY_EXTRACTION', True),
        'enable_structured_profile_memory': _env_bool('ENABLE_STRUCTURED_PROFILE_MEMORY', True),
        'enable_semantic_memory': _env_bool('ENABLE_SEMANTIC_MEMORY', True),
        'enable_conversation_history': _env_bool('ENABLE_CONVERSATION_HISTORY', True),
        'enable_cross_device_sync': _env_bool('ENABLE_CROSS_DEVICE_SYNC', True),
        'enable_cross_model_memory': _env_bool('ENABLE_CROSS_MODEL_MEMORY', True),
        'enable_memory_deduplication': _env_bool('ENABLE_MEMORY_DEDUPLICATION', True),
        'enable_memory_correction': _env_bool('ENABLE_MEMORY_CORRECTION', True),
        'enable_memory_retrieval': _env_bool('ENABLE_MEMORY_RETRIEVAL', True),
        'enable_activity_memory': _env_bool('ENABLE_ACTIVITY_MEMORY', True),
        'enable_memory_consent': _env_bool('ENABLE_MEMORY_CONSENT', True),
        'enable_temporary_chat': _env_bool('ENABLE_TEMPORARY_CHAT', True),
        'enable_memory_deletion': _env_bool('ENABLE_MEMORY_DELETION', True),
        'enable_paid_apis': enable_paid,
        'memory_retention_policy': retention,
    }
