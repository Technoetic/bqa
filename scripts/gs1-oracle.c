/* Test-only adapter to the separately checked-out GS1 Barcode Syntax Engine. */
#include <stdio.h>
#include "gs1encoders.h"

static int inspect(const char *dictionary, const char *scan, int requisites) {
    char error[256] = {0};
    gs1_encoder_init_opts_t opts = {
        .struct_size = sizeof(opts),
        .msgBuf = error,
        .msgBufSize = sizeof(error),
        .syntaxDictionary = dictionary
    };
    gs1_encoder *engine = gs1_encoder_init_ex(NULL, &opts);
    if (engine == NULL) {
        fprintf(stderr, "Failed to load pinned dictionary: %s\n", error);
        return 2;
    }
    if (!requisites &&
        !gs1_encoder_setValidationEnabled(engine, gs1_encoder_vREQUISITE_AIS, false)) {
        fputs("Cannot disable requisite AI checks for the comparison profile\n", stderr);
        gs1_encoder_free(engine);
        return 2;
    }
    if (!gs1_encoder_setScanData(engine, scan)) {
        puts("reject");
    } else {
        const char *data = gs1_encoder_getAIdataStr(engine);
        if (data == NULL || data[0] != '(') {
            fputs("Accepted sample does not contain AI data\n", stderr);
            gs1_encoder_free(engine);
            return 2;
        }
        printf("accept\t%s\n", data);
    }
    gs1_encoder_free(engine);
    return 0;
}

int main(int argc, char **argv) {
    if (argc != 3) {
        fputs("Usage: gs1-oracle DICTIONARY AIM-PREFIXED-SCAN\n", stderr);
        return 2;
    }
    if (inspect(argv[1], argv[2], 0) != 0) return 2;
    return inspect(argv[1], argv[2], 1);
}
