import "reflect-metadata";

// Test-only values. I5 tests assert that these never show up in responses, log rows or console output.
process.env.JWT_SECRET = "test-jwt-secret-MUST-NOT-LEAK-7f3a9c";
delete process.env.COMMAND_TIMEOUT_MS;
delete process.env.MAX_OUTPUT_BYTES;
