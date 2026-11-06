"""Phase 3: Add pg_trgm extension for sparse retrieval.

Revision ID: 003_add_trgm_extension
Revises: 001_initial_schema
"""
from alembic import op
import sqlalchemy as sa


revision = "003_add_trgm_extension"
down_revision = "001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Enable pg_trgm extension for trigram similarity search
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")

    # Add GIN trigram index on chunks.content if not exists
    op.execute("""
        CREATE INDEX IF NOT EXISTS ix_chunks_content_trgm
        ON chunks USING gin (content gin_trgm_ops)
    """)


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_chunks_content_trgm")
    op.execute("DROP EXTENSION IF EXISTS pg_trgm")
