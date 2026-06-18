from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

# 1. MariaDB Connection String
SQLALCHEMY_DATABASE_URL = "mariadb+mariadbconnector://app_user:app_password@127.0.0.1:3306/ugocc_db"

# 2. Create the Engine
engine = create_engine(SQLALCHEMY_DATABASE_URL)

# 3. Create a Session Local class
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

# 4. Base class for our models
Base = declarative_base()

# 5. Dependency helper to get the DB session in endpoints
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
