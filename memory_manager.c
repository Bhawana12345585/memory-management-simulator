// backend/memory_manager.c

#include "C:\Users\ANANYA\mmsp\backend\manager_manager.h"

// Helper function to get the current timestamp in milliseconds
long long get_current_time_ms() {
    struct timespec ts;
    clock_gettime(CLOCK_REALTIME, &ts);
    return (long long)ts.tv_sec * 1000 + (long long)ts.tv_nsec / 1000000;
}

// Helper to find a process by ID
Process* find_process(MemoryManager* manager, const char* processId) {
    for (int i = 0; i < manager->processCount; i++) {
        if (strcmp(manager->processes[i].processId, processId) == 0) {
            return &manager->processes[i];
        }
    }
    return NULL;
}

// --- Initialization and Reset ---
void MM_init(MemoryManager* manager, int totalMemoryKB, int frameSizeKB) {
    if (totalMemoryKB <= 0 || frameSizeKB <= 0 || totalMemoryKB < frameSizeKB) {
        // In a real CLI app, this should print an error and exit
        fprintf(stderr, "Error: Invalid memory configuration.\n");
        exit(EXIT_FAILURE);
    }
    
    manager->totalFrames = totalMemoryKB / frameSizeKB;
    manager->frameSizeKB = frameSizeKB;
    manager->processCount = 0;
    
    for (int i = 0; i < manager->totalFrames; i++) {
        manager->memory[i].processId[0] = '\0';
        manager->memory[i].pageId = -1;
        manager->memory[i].loadTime = 0;
        manager->memory[i].lastAccessTime = 0;
    }
}

void MM_reset(MemoryManager* manager) {
    // Free Page Tables from previous run
    for (int i = 0; i < manager->processCount; i++) {
        free(manager->processes[i].pageTable);
    }
    MM_init(manager, manager->totalFrames * manager->frameSizeKB, manager->frameSizeKB);
}

// --- Process Loading ---
int MM_loadProcess(MemoryManager* manager, const char* processId, int fileSizeKB) {
    if (manager->processCount >= MAX_PROCESSES) {
        fprintf(stderr, "Error: Max processes reached.\n");
        return 0; // Failure
    }
    
    if (find_process(manager, processId)) {
        fprintf(stderr, "Error: Process ID already exists.\n");
        return 0; // Failure
    }

    int requiredPages = (int)ceil((double)fileSizeKB / manager->frameSizeKB);
    if (requiredPages <= 0) return 0;

    Process* p = &manager->processes[manager->processCount];
    strncpy(p->processId, processId, MAX_ID_LEN - 1);
    p->processId[MAX_ID_LEN - 1] = '\0';
    p->pageCount = requiredPages;
    p->pageFaults = 0;
    p->hits = 0;
    
    // Allocate memory for the Page Table dynamically
    p->pageTable = (int*)malloc(sizeof(int) * requiredPages);
    if (!p->pageTable) {
        fprintf(stderr, "Error: Memory allocation failed for Page Table.\n");
        return 0;
    }
    for (int i = 0; i < requiredPages; i++) {
        p->pageTable[i] = -1; // -1 means not in memory (swapped out)
    }
    
    manager->processCount++;
    return 1; // Success
}

// --- Initial Frame Allocation (Optional, attempts to load all pages if space allows) ---
int MM_allocateInitial(MemoryManager* manager, const char* processId) {
    Process* p = find_process(manager, processId);
    if (!p) return 0;

    int framesAllocated = 0;
    long long currentTime = get_current_time_ms();

    for (int i = 0; i < p->pageCount; i++) {
        int freeFrame = -1;
        // Find the first available free frame
        for (int j = 0; j < manager->totalFrames; j++) {
            if (manager->memory[j].processId[0] == '\0') {
                freeFrame = j;
                break;
            }
        }

        if (freeFrame != -1) {
            // Load page into frame
            FrameData* frame = &manager->memory[freeFrame];
            
            strncpy(frame->processId, p->processId, MAX_ID_LEN - 1);
            frame->pageId = i;
            frame->loadTime = currentTime;
            frame->lastAccessTime = currentTime;
            
            p->pageTable[i] = freeFrame; // Update Page Table
            framesAllocated++;
        } else {
            // Stop allocation if memory is full
            break; 
        }
    }
    return framesAllocated;
}

// --- Replacement Algorithms ---

// FIFO: Finds the frame loaded earliest
int MM_findFIFOVictim(MemoryManager* manager) {
    long long oldestLoadTime = -1;
    int victimFrame = -1;
    
    for (int i = 0; i < manager->totalFrames; i++) {
        // Ensure frame is allocated before checking time
        if (manager->memory[i].processId[0] != '\0') {
            if (victimFrame == -1 || manager->memory[i].loadTime < oldestLoadTime) {
                oldestLoadTime = manager->memory[i].loadTime;
                victimFrame = i;
            }
        }
    }
    return victimFrame;
}

// LRU: Finds the frame that hasn't been accessed for the longest time
int MM_findLRUVictim(MemoryManager* manager) {
    long long oldestAccessTime = -1;
    int victimFrame = -1;
    
    for (int i = 0; i < manager->totalFrames; i++) {
        if (manager->memory[i].processId[0] != '\0') {
            if (victimFrame == -1 || manager->memory[i].lastAccessTime < oldestAccessTime) {
                oldestAccessTime = manager->memory[i].lastAccessTime;
                victimFrame = i;
            }
        }
    }
    return victimFrame;
}

// Optimal: Finds the page that will not be used for the longest period of time
int MM_findOptimalVictim(MemoryManager* manager, const int* queue, int startIndex) {
    int maxFutureDistance = -1;
    int victimFrame = -1;
    
    for (int i = 0; i < manager->totalFrames; i++) {
        if (manager->memory[i].processId[0] == '\0') continue; // Skip free frames
        
        int currentDistance = 0;
        int foundInFuture = 0;
        
        // Find how far in the future this frame's page is referenced
        for (int q = startIndex; q < startIndex + MAX_QUEUE_SIZE; q += 2) { 
            // Queue format: [PId_idx, PageId, PId_idx, PageId, ...]
            // Assuming the queue array passed here contains index and page ID
            
            if (q + 1 >= startIndex + MAX_QUEUE_SIZE) break; // Check bounds

            // The queue stores the *index* of the process in the manager's array
            const char* futureProcessId = manager->processes[queue[q]].processId;
            int futurePageId = queue[q+1];
            
            if (strcmp(manager->memory[i].processId, futureProcessId) == 0 && manager->memory[i].pageId == futurePageId) {
                currentDistance = q - startIndex; // Distance in steps
                foundInFuture = 1;
                break;
            }
        }
        
        if (!foundInFuture) {
            // If never referenced again, this is the best victim
            return i;
        }

        if (currentDistance > maxFutureDistance) {
            maxFutureDistance = currentDistance;
            victimFrame = i;
        }
    }
    return victimFrame;
}

// --- Core Simulation Logic ---
int MM_simulateAccess(MemoryManager* manager, const char* processId, int pageId, const char* algorithm, const int* queue, int startIndex) {
    Process* p = find_process(manager, processId);
    if (!p) return -1; // Process not found

    if (pageId >= p->pageCount) return -2; // Invalid page ID

    long long currentTime = get_current_time_ms();
    int frameIndex = p->pageTable[pageId];
    
    // --- 1. Check for HIT ---
    if (frameIndex != -1) {
        // HIT: Page found in memory
        p->hits++;
        manager->memory[frameIndex].lastAccessTime = currentTime; // Update for LRU
        return frameIndex; // Return the frame index
    }
    
    // --- 2. PAGE FAULT (Must load the page) ---
    p->pageFaults++;
    
    int freeFrame = -1;
    int victimFrame = -1;
    
    // First, try to find a free frame
    for (int i = 0; i < manager->totalFrames; i++) {
        if (manager->memory[i].processId[0] == '\0') {
            freeFrame = i;
            break;
        }
    }

    if (freeFrame == -1) {
        // Memory is full, must find a victim using the algorithm
        if (strcmp(algorithm, "FIFO") == 0) {
            victimFrame = MM_findFIFOVictim(manager);
        } else if (strcmp(algorithm, "LRU") == 0) {
            victimFrame = MM_findLRUVictim(manager);
        } else if (strcmp(algorithm, "Optimal") == 0) {
            victimFrame = MM_findOptimalVictim(manager, queue, startIndex);
        } else {
            fprintf(stderr, "Error: Unknown algorithm %s\n", algorithm);
            return -3; // Algorithm error
        }
        
        // Unmap the victim's page table entry
        if (victimFrame != -1) {
            FrameData* victimFrameData = &manager->memory[victimFrame];
            Process* victimProcess = find_process(manager, victimFrameData->processId);
            if (victimProcess) {
                victimProcess->pageTable[victimFrameData->pageId] = -1; // Unmap
            }
            freeFrame = victimFrame;
        } else {
            // Should not happen if memory is full, but a safeguard
            return -4;
        }
    }
    
    // --- 3. Load the new page into the free/victim frame ---
    if (freeFrame != -1) {
        FrameData* frame = &manager->memory[freeFrame];
        
        strncpy(frame->processId, p->processId, MAX_ID_LEN - 1);
        frame->pageId = pageId;
        frame->loadTime = currentTime;
        frame->lastAccessTime = currentTime;
        
        p->pageTable[pageId] = freeFrame; // Map the new page
        return freeFrame; // Return the frame index
    }
    
    return -5; // Should not be reached
}