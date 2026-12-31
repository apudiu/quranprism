-- Private things. Every statement here has the owner in its WHERE or takes the row from one
-- that has; there is no way to ask without. Whoever writes holds LockUser, so that limits and
-- names are counted by one at a time.

-- name: CountBookmarks :one
SELECT COUNT(*) FROM bookmarks WHERE user_id = $1;

-- name: CreateBookmark :one
-- No row comes back when there is no such Ayah. An error of the foreign key would say the
-- same, and also write the values into the log of the database.
INSERT INTO bookmarks (user_id, surah_id, ayah_number, note_md)
SELECT sqlc.arg('user_id')::UUID, a.surah_id, a.number, sqlc.narg('note_md')::TEXT
FROM ayahs a
WHERE a.surah_id = sqlc.arg('surah') AND a.number = sqlc.arg('ayah')
RETURNING id;

-- name: GetBookmark :one
SELECT b.id, b.surah_id, b.ayah_number, b.note_md, b.created_at, b.updated_at,
       ARRAY(SELECT l.category_id FROM bookmark_category_link l
             WHERE l.bookmark_id = b.id AND l.user_id = b.user_id ORDER BY l.category_id)::UUID[] AS category_ids
FROM bookmarks b
WHERE b.id = $1 AND b.user_id = $2;

-- name: ListBookmarks :many
-- Newest first (BM-12), from the one behind the cursor on. An empty filter lets all through.
SELECT b.id, b.surah_id, b.ayah_number, b.note_md, b.created_at, b.updated_at,
       ARRAY(SELECT l.category_id FROM bookmark_category_link l
             WHERE l.bookmark_id = b.id AND l.user_id = b.user_id ORDER BY l.category_id)::UUID[] AS category_ids
FROM bookmarks b
WHERE b.user_id = sqlc.arg('user_id')
  AND (sqlc.narg('surah')::SMALLINT IS NULL OR b.surah_id = sqlc.narg('surah'))
  AND (sqlc.narg('ayah')::SMALLINT IS NULL OR b.ayah_number = sqlc.narg('ayah'))
  AND (sqlc.narg('category_id')::UUID IS NULL OR EXISTS (
        SELECT 1 FROM bookmark_category_link f
        WHERE f.bookmark_id = b.id AND f.user_id = b.user_id AND f.category_id = sqlc.narg('category_id')))
  AND (sqlc.narg('before')::TIMESTAMPTZ IS NULL
       OR (b.created_at, b.id) < (sqlc.narg('before')::TIMESTAMPTZ, sqlc.narg('before_id')::UUID))
ORDER BY b.created_at DESC, b.id DESC
LIMIT sqlc.arg('max_rows');

-- name: ListBookmarkedAyahs :many
SELECT ayah_number, COUNT(*) AS n
FROM bookmarks
WHERE user_id = $1 AND surah_id = $2
GROUP BY ayah_number
ORDER BY ayah_number;

-- name: UpdateBookmark :execrows
UPDATE bookmarks
SET note_md    = CASE WHEN sqlc.arg('set_note')::BOOLEAN THEN sqlc.narg('note_md')::TEXT ELSE note_md END,
    updated_at = NOW()
WHERE id = sqlc.arg('id') AND user_id = sqlc.arg('user_id');

-- name: DeleteBookmark :execrows
DELETE FROM bookmarks WHERE id = $1 AND user_id = $2;

-- name: LinkBookmarkCategories :execrows
-- Takes only categories of the same owner. Fewer rows than ids: one of them is not.
INSERT INTO bookmark_category_link (bookmark_id, category_id, user_id)
SELECT b.id, c.id, c.user_id
FROM bookmarks b
JOIN bookmark_categories c ON c.user_id = b.user_id
WHERE b.id = sqlc.arg('bookmark_id') AND b.user_id = sqlc.arg('user_id') AND c.id = ANY (sqlc.arg('category_ids')::UUID[]);

-- name: UnlinkBookmarkCategories :exec
DELETE FROM bookmark_category_link WHERE bookmark_id = $1 AND user_id = $2;

-- name: ListBookmarkCategories :many
SELECT id, name, created_at FROM bookmark_categories WHERE user_id = $1 ORDER BY lower(name), id;

-- name: CreateBookmarkCategory :one
-- No row comes back when the name is taken.
INSERT INTO bookmark_categories (user_id, name) VALUES ($1, $2)
ON CONFLICT DO NOTHING
RETURNING id, name, created_at;

-- name: BookmarkCategoryNameTaken :one
SELECT EXISTS (
    SELECT 1 FROM bookmark_categories
    WHERE user_id = sqlc.arg('user_id') AND id <> sqlc.arg('except_id')
      AND lower(name COLLATE pg_c_utf8) = lower(sqlc.arg('name')::TEXT COLLATE pg_c_utf8)
)::BOOLEAN AS taken;

-- name: RenameBookmarkCategory :one
UPDATE bookmark_categories SET name = $3 WHERE id = $1 AND user_id = $2
RETURNING id, name, created_at;

-- name: DeleteBookmarkCategory :execrows
-- Its links go with it, the bookmarks stay (BM-11).
DELETE FROM bookmark_categories WHERE id = $1 AND user_id = $2;

-- name: DeleteBookmarksOfUser :exec
DELETE FROM bookmarks WHERE user_id = $1;

-- name: DeleteBookmarkCategoriesOfUser :exec
DELETE FROM bookmark_categories WHERE user_id = $1;

-- name: DeleteBookmarkLinksOfUser :exec
DELETE FROM bookmark_category_link WHERE user_id = $1;

-- name: ExportBookmarks :many
SELECT b.surah_id AS surah, b.ayah_number AS ayah, b.note_md, b.created_at, b.updated_at,
       ARRAY(SELECT c.name FROM bookmark_category_link l JOIN bookmark_categories c ON c.id = l.category_id
             WHERE l.bookmark_id = b.id AND l.user_id = b.user_id ORDER BY c.name)::TEXT[] AS categories
FROM bookmarks b
WHERE b.user_id = @user_id
ORDER BY b.created_at, b.id
LIMIT @max_rows OFFSET @skip;
