from services.ai_providers.providers import PROVIDERS, catalog as _full_catalog, reply as _full_reply


def catalog():
    return _full_catalog().get('providers', [])


def reply(provider, messages):
    res = _full_reply(provider, messages)
    return res['content']
