from django.contrib import admin
from .models import CustomAgent, AgentExecution, AgentExecutionStep

admin.site.register(CustomAgent)
admin.site.register(AgentExecution)
admin.site.register(AgentExecutionStep)
