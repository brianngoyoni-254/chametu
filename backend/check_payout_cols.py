from dotenv import load_dotenv
load_dotenv(dotenv_path='.env')

from app import create_app, db
from sqlalchemy import inspect, text

app = create_app()
with app.app_context():
    insp = inspect(db.engine)
    cols = [c['name'] for c in insp.get_columns('chamas')]
    print("DB HOST:", db.engine.url.host)
    print("DB NAME:", db.engine.url.database)
    print("Payout columns:", [c for c in cols if c.startswith('payout_')])
    try:
        ver = db.session.execute(text("SELECT version_num FROM alembic_version")).scalar()
        print("ALEMBIC VERSION:", ver)
    except Exception as e:
        print("alembic_version error:", e)
