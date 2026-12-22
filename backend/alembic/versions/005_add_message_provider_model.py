"""add message provider and model

Revision ID: 005_add_message_provider_model
Revises: 43dc00048bc7
Create Date: 2026-12-21 00:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '005_add_message_provider_model'
down_revision: Union[str, None] = '43dc00048bc7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('messages', sa.Column('provider', sa.String(length=64), nullable=True))
    op.add_column('messages', sa.Column('model', sa.String(length=256), nullable=True))


def downgrade() -> None:
    op.drop_column('messages', 'model')
    op.drop_column('messages', 'provider')
