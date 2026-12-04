import { describeDriverContract } from "../../testing/driver-contract.ts";
import { createPostgresDriver } from "./driver.ts";

describeDriverContract("postgres", createPostgresDriver);
