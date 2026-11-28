"""Made-up factor files, shaped like the CLEER factor CSV. The real factors never appear in the repository."""

HEADER = "release,cleer_model,input_wh_per_token,input_sd_wh_per_token,output_wh_per_token,output_sd_wh_per_token"


def factor_csv(*rows: str) -> bytes:
    return "\n".join([HEADER, *rows, ""]).encode()


FIRST_RELEASE = factor_csv("TEST-01,model-a,0.001,0.0002,0.01,0.002", "TEST-01,model-b,0.003,,0.03,")
