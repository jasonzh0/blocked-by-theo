-- The short-lived session keeps the header photo for the banner download, like the avatar.
ALTER TABLE sessions ADD COLUMN banner TEXT;
