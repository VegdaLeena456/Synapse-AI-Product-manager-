import asyncio
from sqlalchemy import select
from app.db.session import AsyncSessionLocal
from app.models.mode import Mode, DEFAULT_MODES

async def sync_modes():
    # Use the async session factory from your session.py
    async with AsyncSessionLocal() as db:
        try:
            for mode_data in DEFAULT_MODES:
                # Check if the mode exists
                result = await db.execute(select(Mode).where(Mode.slug == mode_data["slug"]))
                existing = result.scalar_one_or_none()
                
                if existing:
                    # Update existing fields
                    for key, value in mode_data.items():
                        setattr(existing, key, value)
                    print(f"✅ Updated mode: {mode_data['slug']}")
                else:
                    # Create new mode
                    db.add(Mode(**mode_data))
                    print(f"✨ Created new mode: {mode_data['slug']}")
            
            await db.commit()
            print("🚀 All modes successfully synced to the database!")
            
        except Exception as e:
            await db.rollback()
            print(f"❌ Error updating modes: {e}")

if __name__ == "__main__":
    # Run the async function
    asyncio.run(sync_modes())