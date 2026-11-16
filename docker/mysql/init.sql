-- Development database only (docker-compose.yml).
-- Lets the app account create the Prisma shadow database (prisma migrate dev)
-- and the *_test database used by the API tests.
GRANT ALL PRIVILEGES ON *.* TO 'app'@'%';
FLUSH PRIVILEGES;
