from django.contrib import admin
from .models import PromptTemplate, FavoritePrompt, SavedResponse, ModelComparison

admin.site.register(PromptTemplate)
admin.site.register(FavoritePrompt)
admin.site.register(SavedResponse)
admin.site.register(ModelComparison)
