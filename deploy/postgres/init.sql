-- First start of the compose PostgreSQL (docker-entrypoint-initdb.d): besides the production
-- database `l18`, one for the test-mode server and one for the D1 contract tests and D4 volume run.
create database l18_test;
create database l18_unit;
