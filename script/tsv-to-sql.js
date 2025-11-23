#!/usr/bin/env node

/**
 * TSV to SQL Converter
 * Converts a TSV file with quiz questions to SQL INSERT statements
 * 
 * Usage: node script/tsv-to-sql.js <input-tsv-file> <output-sql-file> [question-set-id]
 * Example: node script/tsv-to-sql.js data.tsv output.sql 1
 * 
 * Arguments:
 *   input-tsv-file    - Path to the input TSV file
 *   output-sql-file   - Path to the output SQL file
 *   question-set-id   - (Optional) Question set ID (default: 1)
 */

const fs = require('fs');
const path = require('path');

// Configuration
const BATCH_SIZE = 100; // Number of records per INSERT statement
const TABLE_NAME = 'questions';

/**
 * Escape single quotes and backslashes for SQL
 */
function escapeSqlString(str) {
  if (!str) return '';
  return str
    .replace(/\\/g, '\\\\')  // Escape backslashes first
    .replace(/'/g, "''");     // Escape single quotes
}

/**
 * Parse a TSV line into columns
 */
function parseTsvLine(line) {
  return line.split('\t');
}

/**
 * Convert TSV data to SQL INSERT statements
 */
function convertTsvToSql(tsvContent, questionSetId = 1) {
  const lines = tsvContent.split('\n').filter(line => line.trim());
  
  if (lines.length === 0) {
    throw new Error('TSV file is empty');
  }

  // Skip header row
  const dataLines = lines.slice(1);
  
  if (dataLines.length === 0) {
    throw new Error('No data rows found in TSV file');
  }

  const sqlStatements = [];
  const values = [];
  let skippedCount = 0;

  console.log(`Processing ${dataLines.length} rows...`);

  for (let i = 0; i < dataLines.length; i++) {
    const line = dataLines[i];
    const columns = parseTsvLine(line);

    // Validate row has at least 3 columns (question, answer, reading)
    if (columns.length < 3) {
      console.warn(`Warning: Skipping row ${i + 2} - insufficient columns`);
      skippedCount++;
      continue;
    }

    const questionText = columns[0].trim();
    const answer = columns[1].trim();
    const answerReading = columns[2].trim();

    // Skip rows with empty required fields
    if (!questionText || !answer || !answerReading) {
      console.warn(`Warning: Skipping row ${i + 2} - empty required field`);
      skippedCount++;
      continue;
    }

    // Add to values array
    values.push({
      questionText: escapeSqlString(questionText),
      answer: escapeSqlString(answer),
      answerReading: escapeSqlString(answerReading)
    });

    // Create batch INSERT when we reach BATCH_SIZE
    if (values.length === BATCH_SIZE) {
      sqlStatements.push(createInsertStatement(values, questionSetId));
      values.length = 0; // Clear array
    }

    // Progress indicator
    if ((i + 1) % 100 === 0) {
      console.log(`Processed ${i + 1}/${dataLines.length} rows...`);
    }
  }

  // Add remaining values
  if (values.length > 0) {
    sqlStatements.push(createInsertStatement(values, questionSetId));
  }

  console.log(`\nConversion complete!`);
  console.log(`- Total rows processed: ${dataLines.length}`);
  console.log(`- Rows converted: ${dataLines.length - skippedCount}`);
  console.log(`- Rows skipped: ${skippedCount}`);
  console.log(`- SQL statements generated: ${sqlStatements.length}`);

  return sqlStatements.join('\n\n');
}

/**
 * Create an INSERT statement for a batch of values
 */
function createInsertStatement(values, questionSetId = 1) {
  const valueStrings = values.map(v => 
    `  ('${v.questionText}', '${v.answer}', '${v.answerReading}', ${questionSetId})`
  );

  return `INSERT INTO ${TABLE_NAME} (question_text, answer, answer_reading, question_set_id) VALUES\n${valueStrings.join(',\n')};`;
}

/**
 * Main execution
 */
function main() {
  const args = process.argv.slice(2);

  if (args.length < 2 || args.length > 3) {
    console.error('Usage: node script/tsv-to-sql.js <input-tsv-file> <output-sql-file> [question-set-id]');
    console.error('Example: node script/tsv-to-sql.js data.tsv output.sql 1');
    console.error('\nArguments:');
    console.error('  input-tsv-file    - Path to the input TSV file');
    console.error('  output-sql-file   - Path to the output SQL file');
    console.error('  question-set-id   - (Optional) Question set ID (default: 1)');
    process.exit(1);
  }

  const [inputFile, outputFile, questionSetIdArg] = args;
  const questionSetId = questionSetIdArg ? parseInt(questionSetIdArg, 10) : 1;

  // Validate question set ID
  if (isNaN(questionSetId) || questionSetId < 1) {
    console.error('Error: question-set-id must be a positive integer');
    process.exit(1);
  }

  // Check if input file exists
  if (!fs.existsSync(inputFile)) {
    console.error(`Error: Input file '${inputFile}' not found`);
    process.exit(1);
  }

  try {
    console.log(`Reading TSV file: ${inputFile}`);
    console.log(`Question Set ID: ${questionSetId}`);
    const tsvContent = fs.readFileSync(inputFile, 'utf-8');

    console.log('Converting to SQL...\n');
    const sqlContent = convertTsvToSql(tsvContent, questionSetId);

    // Add header comment to SQL file
    const header = `-- Generated SQL INSERT statements for ${TABLE_NAME} table
-- Source: ${path.basename(inputFile)}
-- Generated: ${new Date().toISOString()}
--
-- To import this file into SQLite:
-- sqlite3 database.db < ${path.basename(outputFile)}
--
-- Or execute in your SQL client

`;

    const fullContent = header + sqlContent;

    console.log(`\nWriting SQL file: ${outputFile}`);
    fs.writeFileSync(outputFile, fullContent, 'utf-8');

    console.log('\n✓ Success! SQL file generated successfully.');
    console.log(`\nTo import into database, run:`);
    console.log(`  sqlite3 your-database.db < ${outputFile}`);
  } catch (error) {
    console.error(`\nError: ${error.message}`);
    process.exit(1);
  }
}

// Run the script
if (require.main === module) {
  main();
}

module.exports = { convertTsvToSql, escapeSqlString };
