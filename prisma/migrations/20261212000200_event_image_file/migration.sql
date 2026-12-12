ALTER TABLE events ADD COLUMN image_file BYTEA;
ALTER TABLE events ADD CONSTRAINT event_image_file_size_check
  CHECK (image_file IS NULL OR (image_url IS NULL AND octet_length(image_file) BETWEEN 6 AND 262144));
