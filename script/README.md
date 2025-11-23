# TSV to SQL Converter Script

A Node.js script to convert TSV (Tab-Separated Values) files containing quiz questions into SQL INSERT statements for the `questions` table.

## Features

- ✅ Converts TSV format to SQL INSERT statements
- ✅ Proper SQL escaping for special characters (quotes, backslashes)
- ✅ Batch INSERT statements (100 records per statement for efficiency)
- ✅ Progress feedback during conversion
- ✅ Error handling for malformed rows
- ✅ Supports Japanese text (UTF-8)
- ✅ Auto-skips header row
- ✅ Validates required fields

## Usage

### Basic Command

```bash
node script/tsv-to-sql.js <input-tsv-file> <output-sql-file> [question-set-id]
```

**Arguments:**

- `input-tsv-file` - Path to the input TSV file
- `output-sql-file` - Path to the output SQL file
- `question-set-id` - (Optional) Question set ID (default: 1)

### Example

```bash
# Convert with default question set ID (1)
node script/tsv-to-sql.js "/Users/username/Downloads/みんはや問題リストv1.27 - 問題リスト.tsv" backend/questions.sql

# Convert with specific question set ID
node script/tsv-to-sql.js script/test-sample.tsv script/output.sql 2

# Test with sample data (default question set ID)
node script/tsv-to-sql.js script/test-sample.tsv script/output.sql
```

## Input Format

The TSV file should have the following format:

```
問題	答え	読み	最終確認日
[Question text]	[Answer]	[Answer reading]	[Date]
...
```

**Column Mapping:**

- Column 1 (問題) → `question_text`
- Column 2 (答え) → `answer`
- Column 3 (読み) → `answer_reading`
- Column 4 (最終確認日) → Ignored
- `question_set_id` → Set via command line argument (default: 1)

## Output

The script generates a SQL file with:

- Header comments with metadata (source file, generation date)
- Batch INSERT statements (100 records per statement)
- Proper SQL escaping for safe database import

Example output:

```sql
-- Generated SQL INSERT statements for questions table
-- Source: test-sample.tsv
-- Generated: 2025-11-17T16:37:21.363Z

INSERT INTO questions (question_text, answer, answer_reading, question_set_id) VALUES
  ('Question 1...', 'Answer 1', 'Reading 1', 1),
  ('Question 2...', 'Answer 2', 'Reading 2', 1),
  ...
  ('Question 100...', 'Answer 100', 'Reading 100', 1);

INSERT INTO questions (question_text, answer, answer_reading, question_set_id) VALUES
  ('Question 101...', 'Answer 101', 'Reading 101', 1),
  ...
```

## Importing to Database

### SQLite

```bash
sqlite3 your-database.db < output.sql
```

### PostgreSQL

```bash
psql -d your-database -f output.sql
```

### MySQL

```bash
mysql -u username -p database_name < output.sql
```

## Configuration

You can modify the script's behavior by editing these constants at the top of `tsv-to-sql.js`:

```javascript
const BATCH_SIZE = 100; // Number of records per INSERT
const TABLE_NAME = "questions"; // Target table name
```

## Error Handling

The script will:

- ✅ Check if input file exists
- ✅ Validate TSV structure
- ✅ Skip rows with insufficient columns
- ✅ Skip rows with empty required fields
- ✅ Report skipped rows with warnings
- ✅ Display conversion statistics

## Progress Feedback

During conversion, you'll see:

```
Reading TSV file: data.tsv
Question Set ID: 1
Converting to SQL...

Processing 500 rows...
Processed 100/500 rows...
Processed 200/500 rows...
...

Conversion complete!
- Total rows processed: 500
- Rows converted: 498
- Rows skipped: 2
- SQL statements generated: 5

Writing SQL file: output.sql

✓ Success! SQL file generated successfully.
```

## Testing

A test sample file is included:

```bash
node script/tsv-to-sql.js script/test-sample.tsv script/test-output.sql
```

This will convert the 3 sample questions and generate `test-output.sql`.

## Requirements

- Node.js (any recent version)
- No additional dependencies (uses only Node.js built-in modules)

## License

Part of the quiz-activity project.
