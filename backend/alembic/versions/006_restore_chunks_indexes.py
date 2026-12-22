"""restore chunks retrieval indexes

Revision ID: 006_restore_chunks_indexes
Revises: 005_add_message_provider_model
Create Date: 2026-12-22 00:00:00.000000
"""
from typing import Sequence, Union

from alembic import op


revision: str = '006_restore_chunks_indexes'
down_revision: Union[str, None] = '005_add_message_provider_model'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_chunks_embedding
        ON chunks USING ivfflat (embedding vector_cosine_ops)
        WITH (lists = 100)
        """
    )
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_chunks_content_trgm
        ON chunks USING gin (content gin_trgm_ops)
        """
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_chunks_content_trgm")
    op.execute("DROP INDEX IF EXISTS ix_chunks_embedding")
