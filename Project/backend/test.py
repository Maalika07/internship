from sqlalchemy import create_engine, text

engine = create_engine(
    "mariadb+mariadbconnector://app_user:app_password@127.0.0.1:3306/ugocc_db"
)
with engine.connect() as conn:
    print(conn.execute(text("SELECT 1")).scalar())