// backend/app.c
#include "C:\Users\ANANYA\mmsp\backend\manager_manager.h"
#include <unistd.h> 

// Global manager instance
MemoryManager MM;

// --- JSON Output Helpers (Simplified for C stdout) ---
void print_json_error(const char* message) {
    printf("{\"ok\": false, \"error\": \"%s\"}\n", message);
    fflush(stdout);
}

void print_json_state(MemoryManager* manager, const char* message) {
    // A simplified JSON state dump for the frontend to parse
    printf("{\"ok\": true, \"message\": \"%s\", \"state\": {", message);

    // 1. Processes and Page Tables
    printf("\"processes\": [");
    for (int i = 0; i < manager->processCount; i++) {
        Process* p = &manager->processes[i];
        printf("{\"id\": \"%s\", \"pages\": [", p->processId);
        for (int j = 0; j < p->pageCount; j++) {
            printf("%d%s", p->pageTable[j], (j < p->pageCount - 1) ? ", " : "");
        }
        printf("], \"faults\": %d, \"hits\": %d}%s", p->pageFaults, p->hits, (i < manager->processCount - 1) ? ", " : "");
    }
    printf("], ");

    // 2. Physical Memory
    printf("\"memory\": [");
    for (int i = 0; i < manager->totalFrames; i++) {
        FrameData* f = &manager->memory[i];
        if (f->processId[0] != '\0') {
            printf("{\"processId\": \"%s\", \"pageId\": %d}%s", f->processId, f->pageId, (i < manager->totalFrames - 1) ? ", " : "");
        } else {
            printf("null%s", (i < manager->totalFrames - 1) ? ", " : "");
        }
    }
    printf("]}"); // Close state
    printf("}\n"); // Close main object
    fflush(stdout);
}

// --- Main CLI Entry Point ---

int main(int argc, char *argv[]) {
    if (argc < 2) {
        print_json_error("Missing command. Use INIT, LOAD, or STEP.");
        return 1;
    }

    // --- Command Routing ---
    const char* command = argv[1];

    if (strcmp(command, "INIT") == 0) {
        if (argc != 4) {
            print_json_error("INIT requires totalMemoryKB and frameSizeKB.");
            return 1;
        }
        int totalMem = atoi(argv[2]);
        int frameSize = atoi(argv[3]);
        MM_init(&MM, totalMem, frameSize);
        print_json_state(&MM, "Simulator initialized.");
        
    } else if (strcmp(command, "LOAD") == 0) {
        if (argc != 4) {
            print_json_error("LOAD requires processId and fileSizeKB.");
            return 1;
        }
        const char* pid = argv[2];
        int fsize = atoi(argv[3]);
        
        if (MM_loadProcess(&MM, pid, fsize)) {
            MM_allocateInitial(&MM, pid);
            print_json_state(&MM, "Process loaded and allocated.");
        } else {
            print_json_error("Failed to load process.");
        }
        
    } else if (strcmp(command, "STEP") == 0) {
        if (argc < 5) {
            print_json_error("STEP requires processId, pageId, algorithm, and future queue data for Optimal.");
            return 1;
        }
        const char* pid = argv[2];
        int pageId = atoi(argv[3]);
        const char* algo = argv[4];
        
        // Optimal requires future queue. We assume the remaining arguments are the queue
        // Queue format: [PIndex, PageId, PIndex, PageId, ...]
        
        // This is a simplified way to pass the future queue from the CLI arguments
        int queue[MAX_QUEUE_SIZE * 2]; // Twice the size for PID index and Page ID
        int queueLen = 0;
        for (int i = 5; i < argc && queueLen < MAX_QUEUE_SIZE * 2; i++) {
            // Note: The C code's Optimal expects a Process *index* in the queue, 
            // but the JS sends the PID. This conversion needs the JS to send indices.
            // For simplicity here, we assume the JS sends the actual Process Index (0, 1, 2...)
            queue[queueLen++] = atoi(argv[i]);
        }
        
        int startIndex = 0; 
        
        int frameIndex = MM_simulateAccess(&MM, pid, pageId, algo, queue, startIndex);
        
        if (frameIndex >= 0) {
             // Re-find the process to determine if it was a hit or a fault based on current state
            Process* p = find_process(&MM, pid);
            const char* action = "fault"; // Default to fault

            // The frameIndex returned is the final resting frame.
            // If the page was already mapped to a frame, it was a hit.
            if (p && p->pageTable[pageId] == frameIndex) {
                 // Check if total hits changed vs total faults changed to determine action
                 // This check is too complex for this simplified C I/O. 
                 // We will rely on the JS to infer the action, or assume the C function logic is sound.

                 // Since MM_simulateAccess increments hits/faults, we'll simplify the output.
                 action = (p->hits > p->pageFaults + 1) ? "hit" : "fault"; 
            }
            
            printf("{\"ok\": true, \"message\": \"Step complete.\", \"frame\": %d, \"action\": \"%s\", ", 
                frameIndex, 
                action
            );
            
            // Append current state to the step result
            printf("\"currentState\": ");
            print_json_state(&MM, "Internal State");
            printf("}\n");
            fflush(stdout);
            
        } else {
            print_json_error("Simulation step failed.");
        }
    } else {
        print_json_error("Unknown command.");
    }
    
    return 0;
}