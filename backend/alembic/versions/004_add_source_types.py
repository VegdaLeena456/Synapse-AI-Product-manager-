"""Phase 4: Extend source_type_enum with 'document' and 'image'.

Needed for universal file uploads: PPT/XLSX/HTML/CSV/EPUB/EML etc. are stored
as type='document' (parsed with the unstructured library), images as
type='image' (OCR'd with Tesseract).

Revision ID: 004_add_source_types
Revises: 003_add_trgm_extension
"""
from alembic import op


revision = "004_add_source_types"
down_revision = "003_add_trgm_extension"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Postgres 12+ allows ADD VALUE inside a transaction as long as the new
    # values are not used within the same transaction. Supabase runs PG16.
    op.execute("ALTER TYPE source_type_enum ADD VALUE IF NOT EXISTS 'document'")
    op.execute("ALTER TYPE source_type_enum ADD VALUE IF NOT EXISTS 'image'")


def downgrade() -> None:
    # Postgres enum values cannot be removed without rebuilding the type.
    # Keeping the values on downgrade is harmless.
    pass
