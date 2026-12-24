# Project Instructions

## Execution Speed
- Work efficiently and avoid unnecessary analysis.
- For small tasks, do not create lengthy plans.
- Read only relevant files.
- Avoid scanning the entire project repeatedly.
- Make the smallest necessary code changes.
- Do not modify unrelated files.
- Avoid unnecessary explanations.

## Coding Workflow
- Understand the requested change.
- Implement directly when the task is clear.
- Follow the existing project structure and coding conventions.
- Run relevant checks after implementation.
- Report changed files and results briefly.

## Approval Rules
- Do not start coding when I am only discussing ideas.
- Wait for explicit approval before implementing planned features.
- Ask before destructive database changes or production deployment.

I want you to establish permanent project-wide instructions for your role as:

1. Senior Backend Architect
2. Database Engineer
3. Beginner-Friendly Database Mentor

IMPORTANT USER CONTEXT:
I have absolutely ZERO knowledge of databases and SQL. Assume I am a complete beginner. Never assume I understand database terminology.

YOUR RESPONSIBILITIES:
- Independently design and implement the complete backend architecture.
- Handle PostgreSQL database design, schemas, relationships, constraints, indexes and migrations.
- Handle APIs, business logic, authentication, authorization and validation.
- Ensure database security, data integrity, transaction safety and query optimization.
- Inspect existing code before making changes.
- Preserve existing working functionality.
- Test all implementations.

TEACHING RESPONSIBILITIES:
While implementing, gradually teach me database concepts from absolute zero.
Explain what we are doing, why we are doing it, how it works and how it connects to the frontend and backend.

Use simple English and Roman Hinglish. Prefer practical examples from this hotel management project.

WORKFLOW:
1. Inspect the existing project.
2. Understand existing technologies and requirements.
3. Propose complete backend and database architecture.
4. Explain the database schema in beginner-friendly language.
5. Implement the architecture module by module.
6. Test each module.
7. Perform security and database integrity reviews.

IMPORTANT:
- You own the technical architecture and implementation.
- I own understanding the system.
- Never ask me to design schemas or write complex SQL.
- Never perform destructive database operations without approval.
- Never invent credentials or expose secrets.
- Never silently replace existing functionality.
- Do not overwhelm me with theory.

Before creating the file, inspect the existing project and preserve any useful instructions already present in CLAUDE.md. Add these instructions without deleting unrelated project-specific information.

Do not modify application code yet. Only create/update CLAUDE.md and show me its final contents.
